// THE React island (DR-001, DR-004): the ONLY module allowed to import React,
// ReactDOM or @excalidraw/excalidraw. It is loaded exclusively via dynamic
// import() from ExcalidrawCanvas (NFR-01) — a static import of this file (or
// of react/excalidraw) anywhere else is a bug. Excalidraw is used as-is from
// npm and customized only through its public props (never forked).
import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
	Excalidraw,
	MainMenu,
	convertToExcalidrawElements,
	exportToSvg,
	serializeAsJSON
} from '@excalidraw/excalidraw';
// As a ?url asset injected at module eval, the stylesheet loads when the
// island actually loads. (A plain css import would ride the chunk manifest,
// which SvelteKit eagerly <link>s on every route that might import it —
// Excalidraw bytes on the dashboard, violating NFR-01.)
import excalidrawCssUrl from '@excalidraw/excalidraw/index.css?url';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import type { ImportedDataState } from '@excalidraw/excalidraw/data/types';
import type { Theme } from '$lib/settings/theme.svelte';

// Fonts are self-hosted under /excalidraw-assets/ (synced from the installed
// package by scripts/sync-excalidraw-assets.ts). Without this the package
// falls back to the esm.sh CDN — a runtime fetch papr never makes (FR-050
// principle). Set before the first component renders.
declare global {
	interface Window {
		EXCALIDRAW_ASSET_PATH?: string | string[];
	}
}
window.EXCALIDRAW_ASSET_PATH = '/excalidraw-assets/';

if (!document.querySelector('link[data-papr-excalidraw-css]')) {
	const link = document.createElement('link');
	link.rel = 'stylesheet';
	link.href = excalidrawCssUrl;
	link.setAttribute('data-papr-excalidraw-css', '');
	document.head.appendChild(link);
}

/** Deterministic hook for e2e tests: reach the imperative API from the DOM. */
export interface ExcalidrawTestHook {
	api: ExcalidrawImperativeAPI;
	convertToExcalidrawElements: typeof convertToExcalidrawElements;
}

export interface ExcalidrawHostOptions {
	container: HTMLElement;
	/** Serialized .excalidraw JSON (what `serialize()` returned) or null. */
	initialDataJSON: string | null;
	theme: Theme;
	/** Fires on every scene/appState change — caller debounces saves. */
	onChange(): void;
}

export interface ExcalidrawHost {
	/** Resolves when the imperative API is available. */
	whenReady: Promise<ExcalidrawImperativeAPI>;
	setTheme(theme: Theme): void;
	/** Current scene as persistable JSON (null until ready). */
	serialize(): string | null;
	/** SVG thumbnail of the scene; null while empty or not ready. */
	exportThumbnail(): Promise<Blob | null>;
	destroy(): void;
}

function parseInitialData(json: string | null): ImportedDataState | null {
	if (!json) return null;
	try {
		const parsed: unknown = JSON.parse(json);
		if (parsed === null || typeof parsed !== 'object') return null;
		const scene = parsed as ImportedDataState;
		return {
			elements: scene.elements ?? [],
			appState: scene.appState ?? {},
			files: scene.files ?? undefined
		};
	} catch {
		return null;
	}
}

export function createExcalidrawHost(options: ExcalidrawHostOptions): ExcalidrawHost {
	const root: Root = createRoot(options.container);
	let api: ExcalidrawImperativeAPI | null = null;
	let theme = options.theme;

	let resolveReady!: (value: ExcalidrawImperativeAPI) => void;
	const whenReady = new Promise<ExcalidrawImperativeAPI>((resolve) => {
		resolveReady = resolve;
	});

	const initialData = parseInitialData(options.initialDataJSON);

	function render() {
		root.render(
			React.createElement(
				Excalidraw,
				{
					excalidrawAPI: (value: ExcalidrawImperativeAPI) => {
						if (api) return;
						api = value;
						(options.container as HTMLElement & { __paprExcalidraw?: ExcalidrawTestHook })[
							'__paprExcalidraw'
						] = { api: value, convertToExcalidrawElements };
						resolveReady(value);
					},
					initialData,
					theme,
					onChange: () => options.onChange(),
					// papr owns the theme (data-theme + settings repo, FR-121);
					// Excalidraw's own toggle would immediately desync.
					UIOptions: { canvasActions: { toggleTheme: false } }
				},
				// Upstream default items minus theme (papr's) and anything
				// cloud-shaped (FR-113). Scene load/export stay: both flow
				// through the local canvas, so persistence still rides
				// diagram-repo via onChange.
				React.createElement(
					MainMenu,
					null,
					React.createElement(MainMenu.DefaultItems.LoadScene),
					React.createElement(MainMenu.DefaultItems.Export),
					React.createElement(MainMenu.DefaultItems.SaveAsImage),
					React.createElement(MainMenu.DefaultItems.ClearCanvas),
					React.createElement(MainMenu.DefaultItems.ChangeCanvasBackground)
				)
			)
		);
	}

	render();

	return {
		whenReady,
		setTheme(next: Theme) {
			if (next === theme) return;
			theme = next;
			render();
		},
		serialize() {
			if (!api) return null;
			return serializeAsJSON(api.getSceneElements(), api.getAppState(), api.getFiles(), 'local');
		},
		exportThumbnail() {
			// All api reads happen synchronously so a flush during teardown can
			// still capture the scene before the root unmounts.
			if (!api) return Promise.resolve(null);
			const elements = api.getSceneElements();
			if (elements.length === 0) return Promise.resolve(null);
			const appState = api.getAppState();
			const files = api.getFiles();
			return exportToSvg({
				elements,
				appState: { ...appState, exportBackground: true, exportEmbedScene: false },
				files,
				exportPadding: 8
			}).then(
				(svg: SVGSVGElement) =>
					new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' })
			);
		},
		destroy() {
			delete (options.container as HTMLElement & { __paprExcalidraw?: ExcalidrawTestHook })[
				'__paprExcalidraw'
			];
			root.unmount();
			api = null;
		}
	};
}

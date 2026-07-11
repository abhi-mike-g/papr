// @vitest-environment jsdom
// CMP-18 states: docked ⇄ floating (same element — the canvas is never
// remounted, FR-043), Esc-close after a flush (FR-042), and the deference
// rules that let Excalidraw consume Esc first (INT-07). The Excalidraw island
// itself is mocked at the lazy boundary; everything above it is real.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import DiagramDock from './DiagramDock.svelte';
import {
	closeDiagramDock,
	getDiagramDock,
	openDiagramDock,
	setDiagramDockFloating
} from './dock.svelte';

const memory = new Map<string, Blob>();
vi.mock('$lib/persistence/opfs', () => ({
	writeBlob: vi.fn(async (path: string, blob: Blob) => {
		memory.set(path, blob);
	}),
	readBlob: vi.fn(async (path: string) => memory.get(path) ?? null),
	deleteBlob: vi.fn(async (path: string) => {
		memory.delete(path);
	}),
	blobExists: vi.fn(async (path: string) => memory.has(path)),
	deleteTree: vi.fn(async (path: string) => {
		for (const key of [...memory.keys()]) {
			if (key.startsWith(`${path}/`)) memory.delete(key);
		}
	})
}));

const mocks = vi.hoisted(() => {
	const appState = {
		activeTool: { type: 'selection' },
		selectedElementIds: {} as Record<string, boolean>,
		editingTextElement: null as object | null,
		openMenu: null,
		openDialog: null
	};
	const api = {
		getAppState: () => appState,
		getSceneElements: () => [] as unknown[],
		getFiles: () => ({})
	};
	const captured: { onChange: (() => void) | null } = { onChange: null };
	const host = {
		whenReady: Promise.resolve(api),
		setTheme: vi.fn(),
		serialize: vi.fn(() => JSON.stringify({ type: 'excalidraw', elements: [], appState: {} })),
		exportThumbnail: vi.fn(async () => null),
		destroy: vi.fn()
	};
	const createExcalidrawHost = vi.fn((options: { container: HTMLElement; onChange(): void }) => {
		captured.onChange = options.onChange;
		// Give Esc-deference tests a real `.excalidraw` subtree to target.
		const inner = document.createElement('div');
		inner.className = 'excalidraw';
		options.container.appendChild(inner);
		return host;
	});
	return { appState, api, captured, host, createExcalidrawHost };
});

vi.mock('./excalidraw-host', () => ({ createExcalidrawHost: mocks.createExcalidrawHost }));

import { db } from '$lib/persistence/db';
import { getDiagramByOwner } from '$lib/persistence/diagram-repo';

const dock = getDiagramDock();

beforeEach(async () => {
	await Promise.all(db.tables.map((t) => t.clear()));
	memory.clear();
	closeDiagramDock();
	setDiagramDockFloating(false);
	mocks.appState.selectedElementIds = {};
	mocks.appState.activeTool = { type: 'selection' };
	mocks.appState.editingTextElement = null;
	vi.clearAllMocks();
});
afterEach(cleanup);

async function renderOpenDock(ownerRef = 'embed-1') {
	render(DiagramDock);
	openDiagramDock(ownerRef);
	const el = await screen.findByTestId('diagram-dock');
	await waitFor(() => expect(mocks.createExcalidrawHost).toHaveBeenCalled());
	return el;
}

describe('DiagramDock (FR-042/043, CMP-18)', () => {
	it('renders nothing while closed, a docked pane once opened', async () => {
		render(DiagramDock);
		expect(screen.queryByTestId('diagram-dock')).toBeNull();

		openDiagramDock('embed-1');
		const el = await screen.findByTestId('diagram-dock');
		expect(el.getAttribute('data-floating')).toBe('false');
		expect(screen.getByTestId('excalidraw-canvas')).toBeTruthy();
	});

	it('float ⇄ dock toggles state on the SAME element — no canvas remount (FR-043)', async () => {
		const el = await renderOpenDock();
		const toggle = screen.getByTestId('dock-float-toggle');

		await fireEvent.click(toggle);
		expect(screen.getByTestId('diagram-dock')).toBe(el);
		expect(el.getAttribute('data-floating')).toBe('true');
		expect(toggle.getAttribute('aria-pressed')).toBe('true');

		await fireEvent.click(toggle);
		expect(screen.getByTestId('diagram-dock')).toBe(el);
		expect(el.getAttribute('data-floating')).toBe('false');

		// The React island never remounted or tore down across the moves.
		expect(mocks.createExcalidrawHost).toHaveBeenCalledTimes(1);
		expect(mocks.host.destroy).not.toHaveBeenCalled();
	});

	it('the close control flushes the pending scene before closing (FR-042)', async () => {
		await renderOpenDock('embed-close');
		await waitFor(() => expect(mocks.captured.onChange).not.toBeNull());

		// An unsaved change sits inside the debounce window…
		mocks.captured.onChange!();
		await fireEvent.click(screen.getByTestId('dock-close'));

		// …yet the scene reached the repository before the pane closed.
		await waitFor(async () => expect(await getDiagramByOwner('embed-close')).toBeDefined());
		expect(dock.ownerRef).toBeNull();
	});

	it('Esc closes the pane when Excalidraw has nothing to dismiss', async () => {
		const el = await renderOpenDock();
		await fireEvent.keyDown(el, { key: 'Escape' });
		await waitFor(() => expect(dock.ownerRef).toBeNull());
	});

	it('Esc inside the canvas defers to a selection, then closes once plain (INT-07)', async () => {
		const el = await renderOpenDock();
		const inner = el.querySelector('.excalidraw')!;

		mocks.appState.selectedElementIds = { shape: true };
		await fireEvent.keyDown(inner, { key: 'Escape' });
		expect(dock.ownerRef).not.toBeNull();

		mocks.appState.selectedElementIds = {};
		await fireEvent.keyDown(inner, { key: 'Escape' });
		await waitFor(() => expect(dock.ownerRef).toBeNull());
	});

	it('Esc while text-editing or mid-tool never closes the pane', async () => {
		const el = await renderOpenDock();
		const inner = el.querySelector('.excalidraw')!;

		mocks.appState.editingTextElement = {};
		await fireEvent.keyDown(inner, { key: 'Escape' });
		expect(dock.ownerRef).not.toBeNull();

		mocks.appState.editingTextElement = null;
		mocks.appState.activeTool = { type: 'rectangle' };
		await fireEvent.keyDown(inner, { key: 'Escape' });
		expect(dock.ownerRef).not.toBeNull();
	});
});

// The ONE paged.js pipeline (FR-035, DR-007), shared by the in-app Print Layout
// view and the `/print` PDF export route. Everything heavy — the DOM-less HTML
// renderer, the font loaders, paged.js itself — is imported here and only here,
// dynamically, so neither the dashboard nor continuous view pays for it (NFR-01).
//
// THE ORDERING INVARIANT: fonts are not merely requested but actually loaded,
// and `document.fonts.ready` awaited, BEFORE pagination starts. Paginating on
// fallback metrics puts the page breaks in the wrong places — and the result
// looks entirely plausible, which is why the phase is reported and the font
// status is captured rather than assumed.
import { pageCss, type PageSetup } from './page-setup';
import { docTypeScaleCss, PAGED_DOC_SELECTORS } from '../doc-type-scale';
import type { PmDocJson } from '$lib/shared/types';

export type PaginatePhase = 'fonts' | 'paginating';

export interface PagedRenderOptions {
	host: HTMLElement;
	content: PmDocJson;
	title: string;
	setup: PageSetup;
	/**
	 * Lead the pages with the document title, as a printed document needs. The
	 * heading occupies real space on page one, so the `/print` export route and
	 * the exact export preview (CMP-23) must pass the SAME value — the preview
	 * promises the PDF's page breaks, and a title on one side only moves them.
	 */
	includeTitle?: boolean;
	onPhase?: (phase: PaginatePhase) => void;
}

export interface PagedRenderResult {
	pages: number;
	/**
	 * `document.fonts.status` the instant pagination began — 'loaded' means the
	 * invariant above held. Surfaced so it can be asserted, not eyeballed.
	 */
	fontsStatus: string;
}

function escapeText(value: string): string {
	return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** The first family of a catalog stack — what `document.fonts.load` matches. */
function primaryFamily(stack: string): string {
	return stack.split(',')[0]!.trim();
}

/**
 * Force the document's fonts to actually download. `loadFont` only injects the
 * `@font-face` CSS; the browser would not fetch the file until something is
 * laid out in that face — which is exactly the layout we are about to do.
 */
async function ensureFontsLoaded(content: PmDocJson): Promise<void> {
	const [{ collectFontIds, fontById }, { loadFont }] = await Promise.all([
		import('$lib/fonts/catalog'),
		import('$lib/fonts/font-loader.svelte')
	]);
	const ids = [...collectFontIds(content)];
	await Promise.all(ids.map((id) => loadFont(id)));

	const faces: Promise<unknown>[] = [];
	for (const id of ids) {
		const entry = fontById(id);
		if (!entry || entry.source !== 'bundled') continue;
		const family = primaryFamily(entry.stack);
		for (const weight of entry.weights.includes(700) ? [400, 700] : [400]) {
			// A missing/offline face rejects; the stack falls back (FR-130) and
			// pagination proceeds rather than failing the whole view.
			faces.push(document.fonts.load(`${weight} 1em ${family}`).catch(() => undefined));
		}
	}
	await Promise.all(faces);
	if (document.fonts?.ready) await document.fonts.ready;
}

/** embedId → SVG thumbnail markup, so diagrams paginate at their real size. */
async function gatherDiagrams(content: PmDocJson): Promise<Record<string, string>> {
	const [{ collectEmbedIds }, { getThumbnailBlobByOwner }] = await Promise.all([
		import('$lib/shared/pm-embeds'),
		import('$lib/persistence/diagram-repo')
	]);
	const diagrams: Record<string, string> = {};
	for (const embedId of collectEmbedIds(content)) {
		const blob = await getThumbnailBlobByOwner(embedId);
		if (blob) diagrams[embedId] = await blob.text();
	}
	return diagrams;
}

/**
 * Render a rich-text document into `host` as paged.js pages, using the
 * project's page setup (FR-035). Resolves once the pages are in the DOM.
 */
export async function renderPagedDocument(options: PagedRenderOptions): Promise<PagedRenderResult> {
	const { host, content, title, setup } = options;

	options.onPhase?.('fonts');
	const [diagrams] = await Promise.all([gatherDiagrams(content), ensureFontsLoaded(content)]);

	options.onPhase?.('paginating');
	// Captured AFTER the awaits above and BEFORE any layout — this is the
	// invariant made observable.
	const fontsStatus = document.fonts?.status ?? 'unavailable';

	const [{ renderHtmlBody, DOC_CSS }, { Previewer }] = await Promise.all([
		import('$lib/editor/export/render'),
		import('pagedjs')
	]);
	const body = renderHtmlBody(content, { title, diagrams });
	const inner = options.includeTitle
		? `<h1 class="doc-title">${escapeText(title)}</h1>${body}`
		: body;
	// The wrapper DOC_CSS's `main` rules were always written for and never got:
	// this pipeline fed paged.js bare body markup, so those rules matched
	// nothing and the pages fell through to the APP CHROME's type — 14px in the
	// UI face — while the editor rendered the same text at `--editor-fs`. The
	// wrapper makes the export stylesheet apply at all; the type-scale layer
	// below then binds it to the editor's tokens (DR-012).
	const markup = `<main class="papr-doc">${inner}</main>`;

	// Re-paginating (page setup changed, document switched) starts from a clean
	// host — paged.js appends, it does not replace.
	host.replaceChildren();
	await new Previewer().preview(
		markup,
		// Order is the override chain: DOC_CSS's document styling, then the type
		// scale bound to the same tokens the editor reads, then the page
		// geometry — so `pageCss` wins over DOC_CSS's default `@page` margin and
		// both consumers pass the identical string.
		[
			{
				'papr-doc-css': [
					DOC_CSS,
					'main.papr-doc { margin: 0; max-width: none; }',
					docTypeScaleCss(PAGED_DOC_SELECTORS),
					pageCss(setup)
				].join('\n')
			}
		],
		host
	);

	return { pages: host.querySelectorAll('.pagedjs_page').length, fontsStatus };
}

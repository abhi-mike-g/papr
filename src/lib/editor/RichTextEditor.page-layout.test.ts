// @vitest-environment jsdom
// CMP-22 as an EDITING surface (FR-035, DR-012) — the heart of the revision.
//
// The old Print Layout swapped the editor out for a paged.js rendering, so
// "can you write in it?" had exactly one answer: no. These tests keep the new
// answer honest — the page column is the same live editor, so the ribbon, the
// formatting commands and the FR-031 autosave path must work there, and the
// break overlay must track what is actually on the page.
//
// Commands are driven through the RIBBON rather than a stashed editor instance:
// it is the surface a writer actually uses, and it proves the ribbon is wired to
// this editor in this layout. Real keystrokes belong to the e2e (jsdom does not
// implement contenteditable).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { tick } from 'svelte';
import { DEFAULT_PAGE_SETUP, type PageSetup } from './print/page-setup';
import { mmToPx, pageCountFor, usablePageHeightPx } from './print/page-breaks';
import type { DocumentId, PmDocJson } from '$lib/shared/types';

const saveContent = vi.fn<(id: DocumentId, content: PmDocJson) => Promise<void>>();

vi.mock('$lib/persistence/document-repo', () => ({
	saveContent: (id: DocumentId, content: PmDocJson) => saveContent(id, content)
}));
// Font loading is a network/CSS side effect with nothing to say about layout.
vi.mock('$lib/fonts/font-loader.svelte', () => ({ loadFont: () => Promise.resolve() }));

const { default: RichTextEditor } = await import('./RichTextEditor.svelte');

// ——— jsdom has neither layout nor ResizeObserver; supply both, minimally ———

/** Drives the measured column height — jsdom reports 0 for every element. */
let columnHeight = 0;
let observers: (() => void)[] = [];
const nativeOffsetHeight = Object.getOwnPropertyDescriptor(
	globalThis.HTMLElement.prototype,
	'offsetHeight'
);

class StubResizeObserver {
	constructor(private callback: () => void) {}
	observe() {
		observers.push(this.callback);
	}
	disconnect() {
		observers = observers.filter((cb) => cb !== this.callback);
	}
	unobserve() {}
}

/** Grow the document and let the observer fire, exactly as a real edit does. */
async function growTo(height: number) {
	columnHeight = height;
	for (const notify of observers) notify();
	// Past the component's 120ms measurement debounce.
	await new Promise((resolve) => setTimeout(resolve, 220));
	await tick();
}

beforeEach(() => {
	saveContent.mockReset();
	saveContent.mockResolvedValue(undefined);
	columnHeight = 0;
	observers = [];
	vi.stubGlobal('ResizeObserver', StubResizeObserver);
	Object.defineProperty(globalThis.HTMLElement.prototype, 'offsetHeight', {
		configurable: true,
		get: () => columnHeight
	});
});

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	if (nativeOffsetHeight)
		Object.defineProperty(globalThis.HTMLElement.prototype, 'offsetHeight', nativeOffsetHeight);
});

const doc = (text: string): PmDocJson => ({
	type: 'doc',
	content: [{ type: 'paragraph', content: [{ type: 'text', text }] }]
});

function mount(
	layout: 'continuous' | 'print' = 'print',
	pageSetup: PageSetup = DEFAULT_PAGE_SETUP
) {
	return render(RichTextEditor, {
		props: {
			docId: 'doc-1' as DocumentId,
			initialContent: doc('On the page.'),
			features: { bubble: true, zen: true },
			layout,
			pageSetup
		}
	});
}

const scroll = () => screen.getByTestId('editor-scroll');
const column = () => scroll().querySelector('.editor-page') as HTMLElement;
const prose = () => screen.getByTestId('doc-editor');
const marks = () => screen.queryByTestId('page-breaks');
const markCount = () => Number(marks()?.getAttribute('data-break-count') ?? -1);
/**
 * Click a ribbon control by its accessible name. Scoped to the ribbon because
 * the selection bubble offers some of the same commands (CMP-12).
 */
const ribbon = (label: string) =>
	fireEvent.click(within(screen.getByTestId('editor-ribbon')).getByLabelText(label));

const USABLE = usablePageHeightPx(DEFAULT_PAGE_SETUP);

describe('the page column is a real page (CMP-22)', () => {
	it('wears the page geometry from page setup, in real units', async () => {
		mount('print');
		await tick();
		// Asserted through the CSSOM, which is what the browser actually resolves.
		// 210mm × 297mm A4 with 20mm margins — the same numbers `@page` hands the
		// export, so the column is not an impression of a page but the page.
		expect(column().style.width).toBe('210mm');
		expect(column().style.minHeight).toBe('297mm');
		expect(column().style.paddingTop).toBe('20mm');
		expect(column().style.paddingLeft).toBe('20mm');
		expect(scroll().getAttribute('data-layout')).toBe('print');
	});

	it('tracks a page-setup change — legal is a different sheet', async () => {
		const { rerender } = mount('print');
		await rerender({ pageSetup: { ...DEFAULT_PAGE_SETUP, size: 'legal' } });
		await tick();
		expect(column().style.width).toBe('215.9mm');
		expect(column().style.minHeight).toBe('355.6mm');
	});

	it('swaps the axes in landscape', async () => {
		mount('print', { ...DEFAULT_PAGE_SETUP, orientation: 'landscape' });
		await tick();
		expect(column().style.width).toBe('297mm');
		expect(column().style.minHeight).toBe('210mm');
	});

	// `--measure` would clamp a 210mm column to 46rem, quietly making the "page"
	// the wrong width — the print rule has to drop it.
	it('marks the column so the reading measure stops applying', async () => {
		const { rerender } = mount('print');
		await tick();
		expect(column().className).toContain('page-column');
		await rerender({ layout: 'continuous' });
		await tick();
		expect(column().className).not.toContain('page-column');
	});

	it('leaves continuous alone — no column, no overlay, no caption', async () => {
		mount('continuous');
		await tick();
		expect(scroll().getAttribute('data-layout')).toBe('continuous');
		expect(marks()).toBeNull();
		expect(screen.queryByTestId('page-breaks-note')).toBeNull();
		expect(column().getAttribute('style')).toBeNull();
	});

	// DR-012 forbids implying export fidelity. The caption is where that promise
	// is either kept or broken.
	it('says out loud that the breaks are approximate, and names the exact answer', async () => {
		mount('print');
		await tick();
		const note = screen.getByTestId('page-breaks-note').textContent ?? '';
		expect(note).toContain('Approximate');
		expect(note).toContain('≈');
		// Naming the other surface is the point: whichever page-shaped view you
		// are on, the route to the real answer is on screen.
		expect(note).toContain('Preview export');
		expect(note).toContain('PDF');
	});
});

describe('you can write in it (DR-012 — the defect)', () => {
	it('mounts one live, editable ProseMirror surface with its ribbon', async () => {
		mount('print');
		await waitFor(() => expect(prose()).toBeTruthy());
		expect(prose().getAttribute('contenteditable')).toBe('true');
		expect(prose().getAttribute('role')).toBe('textbox');
		// The ribbon is present because it is no longer a lie here.
		expect(screen.getByTestId('editor-ribbon')).toBeTruthy();
		// And nothing announces a read-only surface any more.
		expect(screen.queryByText(/read-only/i)).toBeNull();
	});

	// An inline mark on an empty selection is a STORED mark — no `<strong>` node
	// exists until something is typed into it — so the observable is the ribbon
	// reflecting the editor's state back, which is the full round trip anyway.
	it('applies a formatting mark from the ribbon, and the ribbon reflects it', async () => {
		mount('print');
		await waitFor(() => expect(prose()).toBeTruthy());
		const bold = within(screen.getByTestId('editor-ribbon')).getByLabelText('Bold');
		expect(bold.getAttribute('aria-pressed')).toBe('false');
		await ribbon('Bold');
		await waitFor(() => expect(bold.getAttribute('aria-pressed')).toBe('true'));
		await ribbon('Bold');
		await waitFor(() => expect(bold.getAttribute('aria-pressed')).toBe('false'));
	});

	it('changes block structure from the ribbon (heading, quote, rule)', async () => {
		mount('print');
		await waitFor(() => expect(prose()).toBeTruthy());

		await ribbon('Heading 2');
		await waitFor(() => expect(prose().querySelector('h2')).not.toBeNull());

		await ribbon('Blockquote');
		await waitFor(() => expect(prose().querySelector('blockquote')).not.toBeNull());

		await ribbon('Horizontal rule');
		await waitFor(() => expect(prose().querySelector('hr')).not.toBeNull());
	});

	it('autosaves the edit through the repository — FR-031 does not regress', async () => {
		const { component } = mount('print');
		await waitFor(() => expect(prose()).toBeTruthy());

		await ribbon('Heading 1');
		await tick();
		await (component as unknown as { flush: () => Promise<void> }).flush();

		expect(saveContent).toHaveBeenCalled();
		const [id, saved] = saveContent.mock.calls.at(-1)!;
		expect(id).toBe('doc-1');
		// The heading really is in the JSON that reached the repository.
		expect(JSON.stringify(saved)).toContain('"heading"');
		// …and it is ProseMirror JSON, never HTML (CLAUDE.md).
		expect(typeof saved).toBe('object');
	});

	it('keeps reporting word count and cursor while on the page (FR-033)', async () => {
		const stats: { wordCount: number; cursor: string }[] = [];
		render(RichTextEditor, {
			props: {
				docId: 'doc-1' as DocumentId,
				initialContent: doc('three little words'),
				layout: 'print',
				pageSetup: DEFAULT_PAGE_SETUP,
				onStats: (next: { wordCount: number; cursor: string }) => stats.push(next)
			}
		});
		await waitFor(() => expect(stats.length).toBeGreaterThan(0));
		expect(stats.at(-1)!.wordCount).toBe(3);
		expect(stats.at(-1)!.cursor).toBeTruthy();
	});
});

describe('break overlay tracks the content (CMP-22)', () => {
	it('shows no break while the document fits on one page', async () => {
		mount('print');
		await growTo(USABLE * 0.5);
		expect(markCount()).toBe(0);
	});

	it('draws a rule per page boundary once the text runs over', async () => {
		mount('print');
		await growTo(USABLE * 2.5);
		expect(markCount()).toBe(2);
	});

	it('recomputes as the document grows and shrinks — the point of measuring', async () => {
		mount('print');
		await growTo(USABLE * 1.2);
		expect(markCount()).toBe(1);
		await growTo(USABLE * 4.2);
		expect(markCount()).toBe(4);
		await growTo(USABLE * 0.4);
		expect(markCount()).toBe(0);
	});

	it('positions the first rule one usable page below the top margin', async () => {
		mount('print');
		await growTo(USABLE * 1.5);
		const rule = marks()!.querySelector('.mark') as HTMLElement;
		expect(Number.parseFloat(rule.style.top)).toBeCloseTo(
			mmToPx(DEFAULT_PAGE_SETUP.margin.top) + USABLE,
			1
		);
	});

	// A bare "Page 2" is an authoritative claim, and a measured break cannot back
	// one. The `≈` travels with the claim because the caption explaining it is at
	// the top of the column and the writer is somewhere near page four.
	it('names the page below each rule, and marks the claim approximate', async () => {
		mount('print');
		await growTo(USABLE * 2.5);
		const labels = [...marks()!.querySelectorAll('.num')].map((n) => n.textContent?.trim());
		expect(labels).toEqual(['≈ Page 2', '≈ Page 3']);
		// …and the mark itself says what the glyph means, for anyone who hovers.
		const title = marks()!.querySelector('.mark')!.getAttribute('title') ?? '';
		expect(title).toContain('Approximate');
		expect(title).toContain('Preview export');
	});

	// A taller page holds more, so the same text breaks less often. The interval
	// is what page setup actually changes — and it must change with no edit.
	it('re-intervals on a page-setup change, with the content untouched', async () => {
		const legal: PageSetup = { ...DEFAULT_PAGE_SETUP, size: 'legal' };
		const height = USABLE * 3.5;
		const { rerender } = mount('print');
		await growTo(height);
		expect(markCount()).toBe(3);

		await rerender({ pageSetup: legal });
		await tick();
		expect(markCount()).toBe(pageCountFor(height, usablePageHeightPx(legal)) - 1);
		expect(markCount()).toBeLessThan(3);
	});

	// The overlay sits above the text; a click landing on it instead of the text
	// would put the caret in the wrong place, and it must stay out of the a11y
	// tree since it is not in reading order (NFR-04).
	it('is inert and hidden from assistive tech', async () => {
		mount('print');
		await growTo(USABLE * 2);
		expect(marks()!.getAttribute('aria-hidden')).toBe('true');
	});

	it('disappears with the layout when switching back to continuous', async () => {
		const { rerender } = mount('print');
		await growTo(USABLE * 2.5);
		expect(markCount()).toBe(2);
		await rerender({ layout: 'continuous' });
		await tick();
		expect(marks()).toBeNull();
	});
});

describe('zen composes with the page layout (INT-03/INT-10)', () => {
	it('keeps the page geometry but hides the break furniture', async () => {
		const { component } = mount('print');
		await growTo(USABLE * 2.5);
		expect(markCount()).toBe(2);
		expect(screen.getByTestId('page-breaks-note')).toBeTruthy();

		(component as unknown as { toggleZen: () => void }).toggleZen();
		await tick();

		// Furniture gone…
		expect(marks()).toBeNull();
		expect(screen.queryByTestId('page-breaks-note')).toBeNull();
		// …page kept, so the writer's line length does not jump mid-thought.
		expect(column().style.width).toBe('210mm');
		expect(scroll().className).toContain('zen');

		(component as unknown as { toggleZen: () => void }).toggleZen();
		await tick();
		await waitFor(() => expect(marks()).not.toBeNull());
	});
});

// @vitest-environment jsdom
// CMP-23 states (FR-035, INT-11, DR-012): loading while paginating, ready with
// a page count, the read-only contract, the NFR-06 confirm gate on a very long
// document, and the error state. The pipeline itself is mocked — paged.js needs
// a real layout engine; what this file owns is the view's contract around it.
//
// This component used to be Print Layout. It is now the EXACT PREVIEW: still
// read-only, but read-only by purpose rather than by limitation — editing moved
// to the page layout (see RichTextEditor.page-layout.test.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, fireEvent } from '@testing-library/svelte';
import { tick } from 'svelte';
import type { DocumentId, DocumentRecord, PmDocJson } from '$lib/shared/types';
import { DEFAULT_PAGE_SETUP } from './page-setup';

const getDocument = vi.fn<(id: DocumentId) => Promise<DocumentRecord | undefined>>();
const renderPagedDocument = vi.fn();

vi.mock('$lib/persistence/document-repo', () => ({
	getDocument: (id: DocumentId) => getDocument(id)
}));
vi.mock('./paginate', () => ({
	renderPagedDocument: (options: unknown) => renderPagedDocument(options)
}));

const { default: ExactPreview } = await import('./ExactPreview.svelte');

function doc(content: PmDocJson): DocumentRecord {
	return {
		id: 'doc-1' as DocumentId,
		projectId: 'project-1',
		parentId: null,
		order: 0,
		title: 'Chapter 1',
		type: 'chapter',
		content,
		synopsis: '',
		label: null,
		status: 'todo'
	} as DocumentRecord;
}

const shortDoc = doc({
	type: 'doc',
	content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a few words here' }] }]
});
const hugeDoc = doc({
	type: 'doc',
	content: [{ type: 'paragraph', content: [{ type: 'text', text: 'w '.repeat(70_000) }] }]
});

function mount(onClose = vi.fn()) {
	render(ExactPreview, {
		props: {
			docId: 'doc-1' as DocumentId,
			title: 'Chapter 1',
			setup: DEFAULT_PAGE_SETUP,
			onClose
		}
	});
	return onClose;
}

const root = () => screen.getByTestId('exact-preview');

beforeEach(() => {
	getDocument.mockReset();
	renderPagedDocument.mockReset();
	getDocument.mockResolvedValue(shortDoc);
	renderPagedDocument.mockResolvedValue({ pages: 3, fontsStatus: 'loaded' });
});
afterEach(cleanup);

describe('loading state (CMP-23)', () => {
	it('shows a busy notice until the pages exist, then the page count', async () => {
		let release!: (value: unknown) => void;
		renderPagedDocument.mockReturnValue(new Promise((resolve) => (release = resolve)));
		mount();

		await waitFor(() => expect(screen.getByTestId('preview-loading')).toBeTruthy());
		expect(screen.getByTestId('preview-loading').getAttribute('aria-busy')).toBe('true');
		expect(screen.queryByTestId('preview-page-count')).toBeNull();

		release({ pages: 3, fontsStatus: 'loaded' });
		await waitFor(() => expect(root().getAttribute('data-preview-state')).toBe('ready'));
		expect(screen.getByTestId('preview-page-count').textContent).toContain('3');
	});

	// The fonts-before-pagination invariant itself belongs to `paginate.ts` and is
	// asserted end to end; what the VIEW owes is reflecting each phase it is told
	// about, in order, so that assertion has something to observe.
	it('reflects each pipeline phase onto data-preview-state, in order', async () => {
		const phases: string[] = [];
		renderPagedDocument.mockImplementation(async (options: { onPhase?: (p: string) => void }) => {
			options.onPhase?.('fonts');
			await tick();
			phases.push(root().getAttribute('data-preview-state') ?? '');
			options.onPhase?.('paginating');
			await tick();
			phases.push(root().getAttribute('data-preview-state') ?? '');
			return { pages: 1, fontsStatus: 'loaded' };
		});
		mount();
		await waitFor(() => expect(root().getAttribute('data-preview-state')).toBe('ready'));
		expect(phases).toEqual(['fonts', 'paginating']);
		expect(root().getAttribute('data-fonts-status')).toBe('loaded');
	});
});

describe('read-only contract (CMP-23)', () => {
	it('names itself an export preview and says it is read-only', async () => {
		const onClose = mount();
		await waitFor(() => expect(root().getAttribute('data-preview-state')).toBe('ready'));
		const badge = screen.getByTestId('preview-readonly').textContent ?? '';
		expect(badge).toContain('read-only');
		// Read-only is only defensible here because it says what it is FOR.
		expect(badge).toContain('export');
		await fireEvent.click(screen.getByTestId('preview-close'));
		expect(onClose).toHaveBeenCalled();
	});

	// The mirror of the page column's caption: that one says approximate and
	// points here, this one says exact. Both surfaces show numbered pages, so
	// these two sentences are the only thing telling them apart.
	it('claims the fidelity the page column disclaims', async () => {
		mount();
		await waitFor(() => expect(root().getAttribute('data-preview-state')).toBe('ready'));
		const badge = screen.getByTestId('preview-readonly').textContent ?? '';
		expect(badge).toContain('Exact');
		expect(badge).toContain('PDF');
		// It must never hedge — hedging here would leave nothing exact at all.
		expect(badge.toLowerCase()).not.toContain('approximate');
		expect(badge).not.toContain('≈');
	});

	it('renders no editable surface — no contenteditable, no textbox role', async () => {
		mount();
		await waitFor(() => expect(root().getAttribute('data-preview-state')).toBe('ready'));
		const pages = screen.getByTestId('preview-pages');
		expect(pages.getAttribute('contenteditable')).toBeNull();
		expect(pages.querySelector('[contenteditable]')).toBeNull();
		expect(screen.queryByRole('textbox')).toBeNull();
	});

	it('closes on Escape — it is a look, not a place (INT-11)', async () => {
		const onClose = mount();
		await waitFor(() => expect(root().getAttribute('data-preview-state')).toBe('ready'));
		await fireEvent.keyDown(window, { key: 'Escape' });
		expect(onClose).toHaveBeenCalled();
	});
});

describe('large-document guard (NFR-06)', () => {
	it('does not paginate a very long document until asked, and says how long', async () => {
		getDocument.mockResolvedValue(hugeDoc);
		mount();
		await waitFor(() => expect(root().getAttribute('data-preview-state')).toBe('confirm'));
		expect(renderPagedDocument).not.toHaveBeenCalled();
		expect(screen.getByTestId('preview-confirm').textContent).toContain('70,000');
	});

	it('paginates once the reader asks anyway', async () => {
		getDocument.mockResolvedValue(hugeDoc);
		mount();
		await waitFor(() => expect(screen.getByTestId('preview-force')).toBeTruthy());
		await fireEvent.click(screen.getByTestId('preview-force'));
		await waitFor(() => expect(root().getAttribute('data-preview-state')).toBe('ready'));
		expect(renderPagedDocument).toHaveBeenCalledOnce();
	});
});

describe('error state (CMP-23)', () => {
	it('reports a failed pagination without implying data loss', async () => {
		renderPagedDocument.mockRejectedValue(new Error('paged.js exploded'));
		mount();
		await waitFor(() => expect(root().getAttribute('data-preview-state')).toBe('error'));
		expect(screen.getByTestId('preview-error').textContent).toContain('Your text is safe');
	});

	it('reports a missing document rather than rendering blank pages', async () => {
		getDocument.mockResolvedValue(undefined);
		mount();
		await waitFor(() => expect(root().getAttribute('data-preview-state')).toBe('error'));
	});

	// A never-edited note still holds `createDocument`'s empty-string default, not
	// ProseMirror JSON. Previewing one is an ordinary blank page — calling it an
	// error made a pristine note look broken the first time you looked at it.
	it('paginates a never-edited document as empty, not as a failure', async () => {
		getDocument.mockResolvedValue({ ...shortDoc, content: '' as unknown as PmDocJson });
		mount();
		await waitFor(() => expect(root().getAttribute('data-preview-state')).toBe('ready'));
		expect(renderPagedDocument).toHaveBeenCalledOnce();
		const [options] = renderPagedDocument.mock.calls.at(-1)!;
		expect((options as { content: PmDocJson }).content).toEqual({ type: 'doc', content: [] });
	});

	// "Matches your exported PDF" is only true if both consumers hand the
	// pipeline the same inputs. The /print route leads with the document title;
	// a preview without it breaks every page in a different place.
	it('paginates with the document title, exactly as the PDF route does', async () => {
		mount();
		await waitFor(() => expect(root().getAttribute('data-preview-state')).toBe('ready'));
		const [options] = renderPagedDocument.mock.calls.at(-1)!;
		expect((options as { includeTitle?: boolean }).includeTitle).toBe(true);
	});
});

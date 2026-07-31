// @vitest-environment jsdom
// CMP-22 states (FR-035): loading while paginating, ready with a page count,
// the read-only affordance, the NFR-06 confirm gate on a very long document,
// and the error state. The pipeline itself is mocked — paged.js needs a real
// layout engine; what this file owns is the view's contract around it.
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

const { default: PrintLayout } = await import('./PrintLayout.svelte');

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

function mount(onEdit = vi.fn()) {
	render(PrintLayout, {
		props: {
			docId: 'doc-1' as DocumentId,
			title: 'Chapter 1',
			setup: DEFAULT_PAGE_SETUP,
			onEdit
		}
	});
	return onEdit;
}

const root = () => screen.getByTestId('print-layout');

beforeEach(() => {
	getDocument.mockReset();
	renderPagedDocument.mockReset();
	getDocument.mockResolvedValue(shortDoc);
	renderPagedDocument.mockResolvedValue({ pages: 3, fontsStatus: 'loaded' });
});
afterEach(cleanup);

describe('loading state (CMP-22)', () => {
	it('shows a busy notice until the pages exist, then the page count', async () => {
		let release!: (value: unknown) => void;
		renderPagedDocument.mockReturnValue(new Promise((resolve) => (release = resolve)));
		mount();

		await waitFor(() => expect(screen.getByTestId('print-loading')).toBeTruthy());
		expect(screen.getByTestId('print-loading').getAttribute('aria-busy')).toBe('true');
		expect(screen.queryByTestId('print-page-count')).toBeNull();

		release({ pages: 3, fontsStatus: 'loaded' });
		await waitFor(() => expect(root().getAttribute('data-print-state')).toBe('ready'));
		expect(screen.getByTestId('print-page-count').textContent).toContain('3');
	});

	// The fonts-before-pagination invariant itself belongs to `paginate.ts` and is
	// asserted end to end; what the VIEW owes is reflecting each phase it is told
	// about, in order, so that assertion has something to observe.
	it('reflects each pipeline phase onto data-print-state, in order', async () => {
		const phases: string[] = [];
		renderPagedDocument.mockImplementation(async (options: { onPhase?: (p: string) => void }) => {
			options.onPhase?.('fonts');
			await tick();
			phases.push(root().getAttribute('data-print-state') ?? '');
			options.onPhase?.('paginating');
			await tick();
			phases.push(root().getAttribute('data-print-state') ?? '');
			return { pages: 1, fontsStatus: 'loaded' };
		});
		mount();
		await waitFor(() => expect(root().getAttribute('data-print-state')).toBe('ready'));
		expect(phases).toEqual(['fonts', 'paginating']);
		expect(root().getAttribute('data-fonts-status')).toBe('loaded');
	});
});

describe('read-only affordance (CMP-22)', () => {
	it('says it is read-only and offers a visible way back to editing', async () => {
		const onEdit = mount();
		await waitFor(() => expect(root().getAttribute('data-print-state')).toBe('ready'));
		expect(screen.getByTestId('print-readonly').textContent).toContain('Read-only');
		await fireEvent.click(screen.getByTestId('print-edit'));
		expect(onEdit).toHaveBeenCalled();
	});

	it('renders no editable surface — no contenteditable, no textbox role', async () => {
		mount();
		await waitFor(() => expect(root().getAttribute('data-print-state')).toBe('ready'));
		const pages = screen.getByTestId('print-pages');
		expect(pages.getAttribute('contenteditable')).toBeNull();
		expect(pages.querySelector('[contenteditable]')).toBeNull();
		expect(screen.queryByRole('textbox')).toBeNull();
	});

	it('leaves on Escape, mirroring how zen exits (INT-03/INT-10)', async () => {
		const onEdit = mount();
		await waitFor(() => expect(root().getAttribute('data-print-state')).toBe('ready'));
		await fireEvent.keyDown(window, { key: 'Escape' });
		expect(onEdit).toHaveBeenCalled();
	});
});

describe('large-document guard (NFR-06)', () => {
	it('does not paginate a very long document until asked, and says how long', async () => {
		getDocument.mockResolvedValue(hugeDoc);
		mount();
		await waitFor(() => expect(root().getAttribute('data-print-state')).toBe('confirm'));
		expect(renderPagedDocument).not.toHaveBeenCalled();
		expect(screen.getByTestId('print-confirm').textContent).toContain('70,000');
	});

	it('paginates once the reader asks anyway', async () => {
		getDocument.mockResolvedValue(hugeDoc);
		mount();
		await waitFor(() => expect(screen.getByTestId('print-force')).toBeTruthy());
		await fireEvent.click(screen.getByTestId('print-force'));
		await waitFor(() => expect(root().getAttribute('data-print-state')).toBe('ready'));
		expect(renderPagedDocument).toHaveBeenCalledOnce();
	});
});

describe('error state (CMP-22)', () => {
	it('reports a failed pagination without implying data loss', async () => {
		renderPagedDocument.mockRejectedValue(new Error('paged.js exploded'));
		mount();
		await waitFor(() => expect(root().getAttribute('data-print-state')).toBe('error'));
		expect(screen.getByTestId('print-error').textContent).toContain('Your text is safe');
	});

	it('reports a missing document rather than rendering blank pages', async () => {
		getDocument.mockResolvedValue(undefined);
		mount();
		await waitFor(() => expect(root().getAttribute('data-print-state')).toBe('error'));
	});
});

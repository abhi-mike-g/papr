// @vitest-environment jsdom
// CMP-10 states: selected (active doc) and rename-inline; the status chip in
// the row cycles through the shared context.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import BinderRow from './BinderRow.svelte';
import { BINDER_CONTEXT_KEY, type BinderContext } from './types';
import type { BinderNode } from './tree';
import type { DocumentId, DocumentRecord } from '$lib/shared/types';

afterEach(cleanup);

function makeNode(overrides: Partial<DocumentRecord> = {}): BinderNode {
	const doc: DocumentRecord = {
		id: 'doc-1' as DocumentId,
		projectId: 'p1' as DocumentRecord['projectId'],
		parentId: null,
		order: 0,
		title: 'Chapter 1',
		type: 'chapter',
		content: '',
		synopsis: '',
		label: null,
		status: 'todo',
		...overrides
	};
	return { id: doc.id, doc, children: [] };
}

function makeCtx(overrides: Partial<BinderContext> = {}): BinderContext {
	return {
		isExpanded: () => true,
		toggleExpanded: vi.fn(),
		isActive: () => false,
		isFocused: () => false,
		isRenaming: () => false,
		renameActive: () => false,
		select: vi.fn(),
		setFocused: vi.fn(),
		commitRename: vi.fn(),
		cancelRename: vi.fn(),
		openMenu: vi.fn(),
		move: vi.fn(),
		cycleStatus: vi.fn(),
		labelFor: () => undefined,
		...overrides
	};
}

function renderRow(node: BinderNode, ctx: BinderContext) {
	return render(BinderRow, {
		props: { node, depth: 0 },
		context: new Map([[BINDER_CONTEXT_KEY, ctx]])
	});
}

describe('BinderRow (CMP-10 / FR-024)', () => {
	it('default state: title, type glyph, status chip; click selects', async () => {
		const ctx = makeCtx();
		renderRow(makeNode(), ctx);
		expect(screen.getByTestId('binder-title').textContent).toBe('Chapter 1');
		expect(screen.getByTestId('status-chip')).toBeTruthy();
		await fireEvent.click(screen.getByTestId('binder-row'));
		expect(ctx.select).toHaveBeenCalledWith('doc-1');
	});

	it('selected state: aria-selected + active styling on the active doc', () => {
		renderRow(makeNode(), makeCtx({ isActive: (id) => id === ('doc-1' as DocumentId) }));
		const row = screen.getByTestId('binder-row');
		expect(row.getAttribute('aria-selected')).toBe('true');
		expect(row.classList.contains('active')).toBe(true);
	});

	it('rename-inline state: input replaces the title, Enter commits, Esc cancels', async () => {
		const ctx = makeCtx({ isRenaming: (id) => id === ('doc-1' as DocumentId) });
		renderRow(makeNode(), ctx);
		expect(screen.queryByTestId('binder-title')).toBeNull();
		const input = screen.getByTestId('rename-inline') as HTMLInputElement;
		expect(input.value).toBe('Chapter 1');

		input.value = 'Part One';
		await fireEvent.keyDown(input, { key: 'Enter' });
		expect(ctx.commitRename).toHaveBeenCalledWith('doc-1', 'Part One');

		await fireEvent.keyDown(input, { key: 'Escape' });
		expect(ctx.cancelRename).toHaveBeenCalled();
	});

	it('status chip in the row cycles without selecting the row (FR-025, INT-04)', async () => {
		const ctx = makeCtx();
		renderRow(makeNode({ status: 'drafting' }), ctx);
		await fireEvent.click(screen.getByTestId('status-chip'));
		expect(ctx.cycleStatus).toHaveBeenCalledWith('doc-1', 'needs-edit');
		expect(ctx.select).not.toHaveBeenCalled();
	});

	it('shows the label dot only when a label is set', () => {
		// Unmigrated free text falls back to the raw string + default color.
		renderRow(makeNode({ label: 'pov-anna' }), makeCtx());
		expect(screen.getByLabelText('Label: pov-anna')).toBeTruthy();
		cleanup();
		renderRow(makeNode(), makeCtx());
		expect(screen.queryByLabelText(/^Label:/)).toBeNull();
	});

	it('resolves a label id to its name and palette color via context (§5)', () => {
		renderRow(
			makeNode({ label: 'lbl-1' }),
			makeCtx({
				labelFor: (id) => (id === 'lbl-1' ? { id, name: 'POV', color: 'accent' } : undefined)
			})
		);
		const dot = screen.getByLabelText('Label: POV');
		expect(dot.getAttribute('style')).toContain('var(--accent)');
	});
});

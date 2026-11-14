// @vitest-environment jsdom
// CMP-02 tree keyboard (FR-024, NFR-04): the container owns the roving-tabindex
// keys for ROWS — and must leave a focused control inside a row its own keys.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import BinderTree from './BinderTree.svelte';
import type { BinderNode } from './tree';
import type { DocumentId, DocumentRecord } from '$lib/shared/types';

afterEach(cleanup);

function makeNode(id: string, title: string): BinderNode {
	const doc: DocumentRecord = {
		id: id as DocumentId,
		projectId: 'p1' as DocumentRecord['projectId'],
		parentId: null,
		order: 0,
		title,
		type: 'chapter',
		content: '',
		synopsis: '',
		label: null,
		status: 'todo'
	};
	return { id: doc.id, doc, children: [] };
}

function mount() {
	const handlers = {
		onSelect: vi.fn(),
		onMove: vi.fn(),
		onCreate: vi.fn(),
		onRename: vi.fn(),
		onDelete: vi.fn(),
		onCycleStatus: vi.fn()
	};
	render(BinderTree, {
		props: { nodes: [makeNode('doc-1', 'Chapter 1')], activeId: null, ...handlers }
	});
	return handlers;
}

describe('BinderTree keyboard (CMP-02 / NFR-04)', () => {
	it('Enter and Space on a row select it', async () => {
		const handlers = mount();
		const row = screen.getByTestId('binder-row');
		await fireEvent.keyDown(row, { key: 'Enter' });
		await fireEvent.keyDown(row, { key: ' ' });
		expect(handlers.onSelect).toHaveBeenCalledTimes(2);
		expect(handlers.onSelect).toHaveBeenLastCalledWith('doc-1');
	});

	it('Enter and Space on the status chip stay with the chip', async () => {
		const handlers = mount();
		const chip = screen.getByTestId('status-chip');
		// The chip is a real, tabbable button inside the row. The tree claiming
		// its Enter/Space selected the row and cancelled the chip's activation,
		// so status could not be cycled from the keyboard here at all.
		const enter = await fireEvent.keyDown(chip, { key: 'Enter' });
		const space = await fireEvent.keyDown(chip, { key: ' ' });
		expect(handlers.onSelect).not.toHaveBeenCalled();
		// fireEvent returns false when a handler called preventDefault().
		expect([enter, space]).toEqual([true, true]);
		await fireEvent.click(chip);
		expect(handlers.onCycleStatus).toHaveBeenCalledExactlyOnceWith('doc-1', 'drafting');
	});
});

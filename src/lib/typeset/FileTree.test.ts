// @vitest-environment jsdom
// SCR-05 file tree ops: select, create (engine default extension applied),
// inline rename, delete — all through callbacks into document-repo.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import FileTree from './FileTree.svelte';
import type { DocumentRecord } from '$lib/shared/types';

afterEach(cleanup);

const files = [
	{ id: 'f1', title: 'main.typ' },
	{ id: 'f2', title: 'chapter.typ' }
] as unknown as DocumentRecord[];

interface TreeHandlers {
	onSelect(id: string): void;
	onCreate(name: string): void;
	onRename(id: string, name: string): void;
	onDelete(id: string): void;
}

function renderTree(over: Partial<TreeHandlers> = {}) {
	const props = {
		files,
		activeId: 'f1',
		defaultExtension: '.typ',
		onSelect: over.onSelect ?? vi.fn<TreeHandlers['onSelect']>(),
		onCreate: over.onCreate ?? vi.fn<TreeHandlers['onCreate']>(),
		onRename: over.onRename ?? vi.fn<TreeHandlers['onRename']>(),
		onDelete: over.onDelete ?? vi.fn<TreeHandlers['onDelete']>()
	};
	render(FileTree, { props });
	return props;
}

describe('FileTree (SCR-05, CMP-02 family)', () => {
	it('lists files with the active row marked', () => {
		renderTree();
		const rows = screen.getAllByTestId('file-row');
		expect(rows).toHaveLength(2);
		expect(rows[0].getAttribute('aria-selected')).toBe('true');
		expect(rows[1].getAttribute('aria-selected')).toBe('false');
	});

	it('clicking a row selects it', async () => {
		const { onSelect } = renderTree();
		await fireEvent.click(screen.getAllByTestId('file-row')[1]);
		expect(onSelect).toHaveBeenCalledWith('f2');
	});

	it('create applies the engine default extension when omitted (FR-054)', async () => {
		const { onCreate } = renderTree();
		await fireEvent.click(screen.getByTestId('file-add'));
		const input = screen.getByTestId('file-create-input') as HTMLInputElement;
		input.value = 'notes';
		await fireEvent.keyDown(input, { key: 'Enter' });
		expect(onCreate).toHaveBeenCalledWith('notes.typ');
	});

	it('create keeps an explicit extension', async () => {
		const { onCreate } = renderTree();
		await fireEvent.click(screen.getByTestId('file-add'));
		const input = screen.getByTestId('file-create-input') as HTMLInputElement;
		input.value = 'refs.bib';
		await fireEvent.keyDown(input, { key: 'Enter' });
		expect(onCreate).toHaveBeenCalledWith('refs.bib');
	});

	it('Enter followed by the removal blur commits create exactly once', async () => {
		// Chromium fires blur when the input unmounts after the Enter commit —
		// without the guard this created the file twice (FR-052 e2e caught it).
		const { onCreate } = renderTree();
		await fireEvent.click(screen.getByTestId('file-add'));
		const input = screen.getByTestId('file-create-input') as HTMLInputElement;
		input.value = 'chapter.typ';
		await fireEvent.keyDown(input, { key: 'Enter' });
		await fireEvent.blur(input);
		expect(onCreate).toHaveBeenCalledTimes(1);
	});

	it('inline rename commits on Enter and cancels on Escape', async () => {
		const { onRename } = renderTree();
		await fireEvent.click(screen.getAllByTestId('file-rename')[1]);
		const input = screen.getByTestId('file-rename-input') as HTMLInputElement;
		input.value = 'intro.typ';
		await fireEvent.keyDown(input, { key: 'Enter' });
		expect(onRename).toHaveBeenCalledWith('f2', 'intro.typ');

		await fireEvent.click(screen.getAllByTestId('file-rename')[0]);
		await fireEvent.keyDown(screen.getByTestId('file-rename-input'), { key: 'Escape' });
		expect(onRename).toHaveBeenCalledTimes(1);
	});

	it('delete fires for the right file', async () => {
		const { onDelete } = renderTree();
		await fireEvent.click(screen.getAllByTestId('file-delete')[0]);
		expect(onDelete).toHaveBeenCalledWith('f1');
	});
});

// @vitest-environment jsdom
// SCR-10 lens switcher (CMP-13, INT-05): three lenses over ONE card model —
// switching re-renders the same cards, never a different data set.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import Corkboard from './Corkboard.svelte';
import type { DocStatus, DocumentId, DocumentRecord } from '$lib/shared/types';

afterEach(cleanup);

function makeDoc(id: string, order: number, status: DocStatus): DocumentRecord {
	return {
		id: id as DocumentId,
		projectId: 'p1' as DocumentRecord['projectId'],
		parentId: null,
		order,
		title: `Title ${id}`,
		type: 'chapter',
		content: '',
		synopsis: '',
		label: null,
		status
	};
}

const docs = [makeDoc('a', 0, 'todo'), makeDoc('b', 1, 'drafting'), makeDoc('c', 2, 'todo')];

function renderBoard() {
	render(Corkboard, {
		props: {
			docs,
			labels: [],
			activeId: null,
			onSelect: vi.fn(),
			onOpen: vi.fn(),
			onCycleStatus: vi.fn(),
			onSetStatus: vi.fn(),
			onSetPosition: vi.fn(),
			onAdd: vi.fn()
		}
	});
}

function cardTitles(): string[] {
	return screen
		.getAllByTestId('corkboard-card')
		.map((card) => card.querySelector('.title')?.textContent ?? '');
}

describe('Corkboard (FR-070, INT-05)', () => {
	it('defaults to the grid lens with cards in manuscript order', () => {
		renderBoard();
		expect(screen.getByTestId('lens-grid')).toBeTruthy();
		expect(cardTitles()).toEqual(['Title a', 'Title b', 'Title c']);
	});

	it('switching lenses re-renders the SAME cards (freeform)', async () => {
		renderBoard();
		await fireEvent.click(screen.getByTestId('segment-freeform'));
		expect(screen.getByTestId('lens-freeform')).toBeTruthy();
		expect(cardTitles()).toEqual(['Title a', 'Title b', 'Title c']);
		// Connectors join sequential documents: n cards → n−1 lines.
		expect(screen.getAllByTestId('connector')).toHaveLength(2);
	});

	it('switching lenses re-renders the SAME cards (lanes, grouped by status)', async () => {
		renderBoard();
		await fireEvent.click(screen.getByTestId('segment-lanes'));
		expect(screen.getByTestId('lens-lanes')).toBeTruthy();
		expect(cardTitles().sort()).toEqual(['Title a', 'Title b', 'Title c']);
		expect(screen.getByTestId('lane-todo').textContent).toContain('Title a');
		expect(screen.getByTestId('lane-todo').textContent).toContain('Title c');
		expect(screen.getByTestId('lane-drafting').textContent).toContain('Title b');
		expect(screen.getByTestId('lane-complete').textContent).not.toContain('Title');
	});

	it('lane ‹ › movers report the status change and disable at the ends', async () => {
		const onSetStatus = vi.fn();
		render(Corkboard, {
			props: {
				docs: [makeDoc('a', 0, 'todo')],
				labels: [],
				activeId: null,
				onSelect: vi.fn(),
				onOpen: vi.fn(),
				onCycleStatus: vi.fn(),
				onSetStatus,
				onSetPosition: vi.fn(),
				onAdd: vi.fn()
			}
		});
		await fireEvent.click(screen.getByTestId('segment-lanes'));
		const prev = screen.getByTestId('lane-move-prev') as HTMLButtonElement;
		expect(prev.disabled).toBe(true); // already in the first lane
		await fireEvent.click(screen.getByTestId('lane-move-next'));
		expect(onSetStatus).toHaveBeenCalledWith('a', 'drafting');
	});

	it('grid exposes the add-card affordance (FR-074)', async () => {
		const onAdd = vi.fn();
		render(Corkboard, {
			props: {
				docs,
				labels: [],
				activeId: null,
				onSelect: vi.fn(),
				onOpen: vi.fn(),
				onCycleStatus: vi.fn(),
				onSetStatus: vi.fn(),
				onSetPosition: vi.fn(),
				onAdd
			}
		});
		await fireEvent.click(screen.getByTestId('corkboard-add'));
		expect(onAdd).toHaveBeenCalled();
	});

	it('lanes: Enter opens and Space selects a focused card; the movers keep their own keys', async () => {
		const handlers = {
			onSelect: vi.fn(),
			onOpen: vi.fn(),
			onCycleStatus: vi.fn(),
			onSetStatus: vi.fn(),
			onSetPosition: vi.fn(),
			onAdd: vi.fn()
		};
		render(Corkboard, { props: { docs, labels: [], activeId: null, ...handlers } });
		await fireEvent.click(screen.getByTestId('segment-lanes'));
		// Every lane item is a svelte-dnd-action draggable, which binds Enter/Space
		// itself and stops the event — the card's keys used to be dead in this
		// lens (Enter started a keyboard drag instead of opening the document).
		const card = screen.getAllByTestId('corkboard-card')[0]!;
		await fireEvent.keyDown(card, { key: 'Enter' });
		expect(handlers.onOpen).toHaveBeenCalledExactlyOnceWith('a');
		await fireEvent.keyDown(card, { key: ' ' });
		expect(handlers.onSelect).toHaveBeenCalledExactlyOnceWith('a');

		// A mover inside the card: its Enter is its own (the button's click).
		handlers.onOpen.mockClear();
		const next = screen.getAllByTestId('lane-move-next')[0]!;
		const allowed = await fireEvent.keyDown(next, { key: 'Enter' });
		expect(allowed).toBe(true); // nobody called preventDefault()
		expect(handlers.onOpen).not.toHaveBeenCalled();
		await fireEvent.click(next);
		expect(handlers.onSetStatus).toHaveBeenCalledExactlyOnceWith('a', 'drafting');
	});
});

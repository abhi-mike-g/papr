// @vitest-environment jsdom
// CMP-08 states: default, selected, dragging, drop-target; title + synopsis +
// label color + status chip; select/open/cycle interactions (SCR-10).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import type { ComponentProps } from 'svelte';
import CorkboardCard from './CorkboardCard.svelte';
import type { DocumentId, DocumentRecord } from '$lib/shared/types';

afterEach(cleanup);

function makeDoc(overrides: Partial<DocumentRecord> = {}): DocumentRecord {
	return {
		id: 'doc-1' as DocumentId,
		projectId: 'p1' as DocumentRecord['projectId'],
		parentId: null,
		order: 0,
		title: 'Chapter 1',
		type: 'chapter',
		content: '',
		synopsis: 'The hero refuses the call.',
		label: null,
		status: 'todo',
		...overrides
	};
}

function renderCard(props: Partial<ComponentProps<typeof CorkboardCard>> = {}) {
	const handlers = { onSelect: vi.fn(), onOpen: vi.fn(), onCycleStatus: vi.fn() };
	render(CorkboardCard, { props: { doc: makeDoc(), ...handlers, ...props } });
	return handlers;
}

describe('CorkboardCard (CMP-08)', () => {
	it('default state: title, synopsis and status chip', () => {
		renderCard();
		const card = screen.getByTestId('corkboard-card');
		expect(card.textContent).toContain('Chapter 1');
		expect(card.textContent).toContain('The hero refuses the call.');
		expect(screen.getByTestId('status-chip').textContent).toContain('To do');
	});

	it('empty synopsis shows a real empty state, not a gap', () => {
		renderCard({ doc: makeDoc({ synopsis: '' }) });
		expect(screen.getByTestId('corkboard-card').textContent).toContain('No synopsis');
	});

	it('renders the label color chip from the project label model', () => {
		renderCard({
			doc: makeDoc({ label: 'lbl-1' }),
			label: { id: 'lbl-1', name: 'POV', color: 'status-complete' }
		});
		const chip = screen.getByTestId('card-label');
		expect(chip.textContent).toContain('POV');
		expect(chip.innerHTML).toContain('var(--status-complete)');
	});

	it('selected / dragging / drop-target states', () => {
		renderCard({ selected: true, dragging: true, dropTarget: true });
		const card = screen.getByTestId('corkboard-card');
		expect(card.getAttribute('aria-pressed')).toBe('true');
		expect(card.classList.contains('selected')).toBe(true);
		expect(card.classList.contains('dragging')).toBe(true);
		expect(card.classList.contains('drop-target')).toBe(true);
	});

	it('click selects; double-click opens in the editor', async () => {
		const handlers = renderCard();
		await fireEvent.click(screen.getByTestId('corkboard-card'));
		expect(handlers.onSelect).toHaveBeenCalledWith('doc-1');
		await fireEvent.dblClick(screen.getByTestId('corkboard-card'));
		expect(handlers.onOpen).toHaveBeenCalledWith('doc-1');
	});

	it('keyboard: Enter opens, Space selects (NFR-04)', async () => {
		const handlers = renderCard();
		const card = screen.getByTestId('corkboard-card');
		await fireEvent.keyDown(card, { key: 'Enter' });
		expect(handlers.onOpen).toHaveBeenCalledWith('doc-1');
		await fireEvent.keyDown(card, { key: ' ' });
		expect(handlers.onSelect).toHaveBeenCalledWith('doc-1');
	});

	it('arrow keys move the card when a lens provides onMoveKey', async () => {
		const onMoveKey = vi.fn();
		renderCard({ onMoveKey });
		const card = screen.getByTestId('corkboard-card');
		await fireEvent.keyDown(card, { key: 'ArrowRight' });
		expect(onMoveKey).toHaveBeenCalledWith(1, 0);
		await fireEvent.keyDown(card, { key: 'ArrowUp' });
		expect(onMoveKey).toHaveBeenCalledWith(0, -1);
	});

	it('status chip cycles without selecting the card (INT-04)', async () => {
		const handlers = renderCard();
		await fireEvent.click(screen.getByTestId('status-chip'));
		expect(handlers.onCycleStatus).toHaveBeenCalledWith('doc-1', 'drafting');
		expect(handlers.onSelect).not.toHaveBeenCalled();
	});

	it('keys on a control inside the card stay with that control (NFR-04)', async () => {
		const handlers = renderCard();
		const chip = screen.getByTestId('status-chip');
		// Enter/Space on the focused chip must reach the chip: the card claiming
		// them would open/select the document and cancel the chip's activation.
		const enter = await fireEvent.keyDown(chip, { key: 'Enter' });
		const space = await fireEvent.keyDown(chip, { key: ' ' });
		expect(handlers.onOpen).not.toHaveBeenCalled();
		expect(handlers.onSelect).not.toHaveBeenCalled();
		// fireEvent returns false when a handler called preventDefault().
		expect([enter, space]).toEqual([true, true]);
		// The card's own keys still work.
		await fireEvent.keyDown(screen.getByTestId('corkboard-card'), { key: 'Enter' });
		expect(handlers.onOpen).toHaveBeenCalledExactlyOnceWith('doc-1');
	});
});

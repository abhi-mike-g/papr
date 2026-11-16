// @vitest-environment jsdom
// CMP-24 states: the grid (initial / grown / at-maximum), each square
// (default / chosen / chosen-header), the header-row option, and the pointer
// and keyboard routes to an insert (FR-036).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import TableSizePicker from './TableSizePicker.svelte';

afterEach(cleanup);

function renderPicker(
	props: { headerRow?: boolean; restingPointer?: { x: number; y: number } | null } = {}
) {
	const onInsert = vi.fn();
	const onHeaderRowChange = vi.fn();
	const view = render(TableSizePicker, {
		props: {
			headerRow: props.headerRow ?? true,
			restingPointer: props.restingPointer ?? null,
			onInsert,
			onHeaderRowChange
		}
	});
	return { ...view, onInsert, onHeaderRowChange };
}

/** A pointer move over a square, at a given viewport position. */
const moveOver = (el: HTMLElement, x: number, y: number) =>
	fireEvent.pointerMove(el, { clientX: x, clientY: y });

const square = (col: number, row: number) => screen.getByTestId(`table-size-${col}-${row}`);
const squares = () => screen.getAllByTestId(/^table-size-\d+-\d+$/);
const label = () => screen.getByTestId('table-size-label').textContent;

describe('TableSizePicker (CMP-24 / FR-036)', () => {
	it('opens on an 8 × 6 grid with 3 × 3 chosen and labelled', () => {
		renderPicker();
		expect(squares()).toHaveLength(48);
		expect(label()).toBe('3 × 3');
	});

	it('draws the choice as a table: header band on top, body below, the rest plain', () => {
		renderPicker();
		expect(square(1, 1).dataset.state).toBe('header');
		expect(square(3, 1).dataset.state).toBe('header');
		expect(square(1, 2).dataset.state).toBe('chosen');
		expect(square(3, 3).dataset.state).toBe('chosen');
		expect(square(4, 1).dataset.state).toBe('default');
		expect(square(1, 4).dataset.state).toBe('default');
	});

	it('draws no header band while Header row is off', () => {
		renderPicker({ headerRow: false });
		expect(square(1, 1).dataset.state).toBe('chosen');
	});

	it('focuses the chosen corner on open and keeps the grid to one tab stop', () => {
		renderPicker();
		expect(document.activeElement).toBe(square(3, 3));
		expect(squares().filter((el) => el.getAttribute('tabindex') === '0')).toEqual([square(3, 3)]);
	});

	it('names each square by the size it stands for', () => {
		renderPicker();
		expect(square(4, 3).getAttribute('aria-label')).toBe('4 columns by 3 rows');
	});

	it('arrow keys resize the choice and focus follows it', async () => {
		renderPicker();
		await fireEvent.keyDown(square(3, 3), { key: 'ArrowRight' });
		await tick();
		expect(label()).toBe('4 × 3');
		expect(document.activeElement).toBe(square(4, 3));

		await fireEvent.keyDown(square(4, 3), { key: 'ArrowUp' });
		await tick();
		expect(label()).toBe('4 × 2');
		expect(document.activeElement).toBe(square(4, 2));
	});

	it('moving the pointer over a square previews that size', async () => {
		renderPicker();
		await moveOver(square(5, 2), 90, 30);
		expect(label()).toBe('5 × 2');
		expect(square(5, 2).dataset.state).toBe('chosen');
		expect(square(5, 1).dataset.state).toBe('header');
		expect(square(3, 3).dataset.state).toBe('default');
	});

	it('the pointer takes focus with its choice, so the focus ring never strands elsewhere', async () => {
		renderPicker();
		expect(document.activeElement).toBe(square(3, 3));
		await moveOver(square(5, 2), 90, 30);
		await tick();
		expect(document.activeElement).toBe(square(5, 2));
	});

	it('a pointer merely resting where the picker opens does not change the choice', async () => {
		// Opened by keyboard or `/table`, the grid can appear under a mouse
		// that is not being used; the browser still reports it as hovering.
		renderPicker({ restingPointer: { x: 130, y: 90 } });
		await moveOver(square(7, 5), 130, 90);
		expect(label()).toBe('3 × 3');

		// Once it actually moves, it counts.
		await moveOver(square(7, 5), 131, 90);
		expect(label()).toBe('7 × 5');
	});

	it('a pointer that has stopped does not fight the arrow keys', async () => {
		renderPicker();
		await moveOver(square(5, 2), 90, 30);
		expect(label()).toBe('5 × 2');
		await fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
		await tick();
		expect(label()).toBe('6 × 2');

		// The grid re-rendering under a still pointer re-reports the hover.
		await moveOver(square(5, 2), 90, 30);
		expect(label()).toBe('6 × 2');
	});

	it('clicking a square inserts that size with the header choice', async () => {
		const { onInsert } = renderPicker();
		await fireEvent.click(square(5, 2));
		expect(onInsert).toHaveBeenCalledExactlyOnceWith({ cols: 5, rows: 2, headerRow: true });
	});

	it('Enter inserts the current choice', async () => {
		const { onInsert } = renderPicker({ headerRow: false });
		await fireEvent.keyDown(square(3, 3), { key: 'ArrowDown' });
		await tick();
		await fireEvent.keyDown(square(3, 4), { key: 'Enter' });
		expect(onInsert).toHaveBeenCalledExactlyOnceWith({ cols: 3, rows: 4, headerRow: false });
	});

	it('Space inserts the current choice', async () => {
		const { onInsert } = renderPicker();
		await fireEvent.keyDown(square(3, 3), { key: ' ' });
		expect(onInsert).toHaveBeenCalledExactlyOnceWith({ cols: 3, rows: 3, headerRow: true });
	});

	it('grows a column once the choice reaches the edge of the grid', async () => {
		renderPicker();
		expect(screen.queryByTestId('table-size-9-1')).toBeNull();
		await moveOver(square(8, 1), 150, 10);
		expect(screen.getByTestId('table-size-9-1')).toBeTruthy();
		expect(squares()).toHaveLength(9 * 6);
	});

	it('stops growing at 20 × 20', async () => {
		renderPicker();
		for (let step = 0; step < 25; step++) {
			await fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
			await tick();
		}
		for (let step = 0; step < 25; step++) {
			await fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
			await tick();
		}
		expect(label()).toBe('20 × 20');
		expect(squares()).toHaveLength(400);
		expect(document.activeElement).toBe(square(20, 20));
	});

	it('reports a change to the Header row option', async () => {
		const { onHeaderRowChange } = renderPicker();
		const checkbox = screen.getByTestId('table-header-row') as HTMLInputElement;
		expect(checkbox.checked).toBe(true);
		await fireEvent.click(checkbox);
		expect(onHeaderRowChange).toHaveBeenCalledExactlyOnceWith(false);
	});
});

// @vitest-environment jsdom
// Diff view states (FR-081, SCR-08): side-by-side added/removed with −/+
// gutters (never color alone), and the no-differences state.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/svelte';
import DiffView from './DiffView.svelte';
import type { DiffRow } from './diff';

afterEach(cleanup);

function renderDiff(rows: DiffRow[]) {
	render(DiffView, { props: { rows, leftTitle: 'Snapshot · yesterday' } });
}

describe('DiffView (FR-081)', () => {
	it('labels removed and added cells and pairs them side-by-side', () => {
		renderDiff([
			{ left: 'kept', right: 'kept', kind: 'same' },
			{ left: 'old line', right: 'new line', kind: 'changed' },
			{ left: 'gone', right: null, kind: 'changed' },
			{ left: null, right: 'fresh', kind: 'changed' }
		]);
		const removed = screen.getAllByLabelText('Removed');
		const added = screen.getAllByLabelText('Added');
		expect(removed.map((cell) => cell.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
			'− old line',
			'− gone'
		]);
		expect(added.map((cell) => cell.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
			'+ new line',
			'+ fresh'
		]);
		expect(screen.queryByTestId('diff-empty')).toBeNull();
	});

	it('shows the no-differences state when every row is same', () => {
		renderDiff([{ left: 'a', right: 'a', kind: 'same' }]);
		expect(screen.getByTestId('diff-empty')).toBeTruthy();
		expect(screen.queryAllByLabelText('Removed')).toHaveLength(0);
	});

	it('column headers name the snapshot and the current side', () => {
		renderDiff([]);
		const view = screen.getByTestId('diff-view');
		expect(view.textContent).toContain('Snapshot · yesterday');
		expect(view.textContent).toContain('Current');
	});
});

// @vitest-environment jsdom
// CMP-04 label picker: select over the project's labels + inline "new label".
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import LabelPicker from './LabelPicker.svelte';
import type { ProjectLabel } from '$lib/shared/types';

afterEach(cleanup);

const labels: ProjectLabel[] = [
	{ id: 'l1', name: 'POV', color: 'accent' },
	{ id: 'l2', name: 'Subplot', color: 'status-complete' }
];

function renderPicker(selected: string | null = null) {
	const handlers = { onSelect: vi.fn(), onCreate: vi.fn() };
	render(LabelPicker, { props: { labels, selected, ...handlers } });
	return handlers;
}

describe('LabelPicker (CMP-04, §5)', () => {
	it('renders None + every project label; the selected one is pressed', () => {
		renderPicker('l2');
		const options = screen.getAllByTestId('label-option');
		expect(options.map((o) => o.textContent?.trim())).toEqual(['POV', 'Subplot']);
		expect(options[1].getAttribute('aria-pressed')).toBe('true');
		expect(screen.getByTestId('label-none').getAttribute('aria-pressed')).toBe('false');
	});

	it('selecting a label (or None) reports the id (or null)', async () => {
		const handlers = renderPicker('l1');
		await fireEvent.click(screen.getAllByTestId('label-option')[1]);
		expect(handlers.onSelect).toHaveBeenCalledWith('l2');
		await fireEvent.click(screen.getByTestId('label-none'));
		expect(handlers.onSelect).toHaveBeenCalledWith(null);
	});

	it('inline new-label flow: name + palette color → onCreate', async () => {
		const handlers = renderPicker();
		await fireEvent.click(screen.getByTestId('label-new'));
		const addButton = screen.getByTestId('label-new-add') as HTMLButtonElement;
		expect(addButton.disabled).toBe(true); // empty name

		await fireEvent.input(screen.getByTestId('label-new-name'), { target: { value: 'Twist' } });
		await fireEvent.click(screen.getByTestId('label-color-status-drafting'));
		expect(addButton.disabled).toBe(false);
		await fireEvent.click(addButton);
		expect(handlers.onCreate).toHaveBeenCalledWith('Twist', 'status-drafting');
		// The form closes back to the affordance.
		expect(screen.queryByTestId('label-new-form')).toBeNull();
		expect(screen.getByTestId('label-new')).toBeTruthy();
	});
});

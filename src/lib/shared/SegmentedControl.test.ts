// @vitest-environment jsdom
// CMP-13 view switcher states: active segment, selection, disabled segment,
// arrow-key movement (radiogroup, NFR-04). Used for the engine chips (SCR-05).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import SegmentedControl from './SegmentedControl.svelte';

afterEach(cleanup);

const segments = [
	{ id: 'typst', label: 'Typst' },
	{ id: 'latex', label: 'LaTeX' }
];

describe('SegmentedControl (CMP-13)', () => {
	it('renders a radiogroup with the active segment checked', () => {
		render(SegmentedControl, {
			props: { segments, active: 'typst', label: 'Typeset engine', onSelect: vi.fn() }
		});
		expect(screen.getByRole('radiogroup', { name: 'Typeset engine' })).toBeTruthy();
		expect(screen.getByTestId('segment-typst').getAttribute('aria-checked')).toBe('true');
		expect(screen.getByTestId('segment-latex').getAttribute('aria-checked')).toBe('false');
	});

	it('clicking a segment selects it', async () => {
		const onSelect = vi.fn();
		render(SegmentedControl, {
			props: { segments, active: 'typst', label: 'Engine', onSelect }
		});
		await fireEvent.click(screen.getByTestId('segment-latex'));
		expect(onSelect).toHaveBeenCalledWith('latex');
	});

	it('arrow keys move between enabled segments', async () => {
		const onSelect = vi.fn();
		render(SegmentedControl, {
			props: { segments, active: 'typst', label: 'Engine', onSelect }
		});
		await fireEvent.keyDown(screen.getByTestId('segment-typst'), { key: 'ArrowRight' });
		expect(onSelect).toHaveBeenCalledWith('latex');
	});

	it('a disabled segment cannot be selected and is skipped by arrows', async () => {
		const onSelect = vi.fn();
		render(SegmentedControl, {
			props: {
				segments: [...segments, { id: 'x', label: 'X', disabled: true }],
				active: 'latex',
				label: 'Engine',
				onSelect
			}
		});
		const disabled = screen.getByTestId('segment-x');
		expect((disabled as HTMLButtonElement).disabled).toBe(true);
		await fireEvent.click(disabled);
		expect(onSelect).not.toHaveBeenCalled();
		// Arrow from latex wraps past the disabled segment back to typst.
		await fireEvent.keyDown(screen.getByTestId('segment-latex'), { key: 'ArrowRight' });
		expect(onSelect).toHaveBeenCalledWith('typst');
	});
});

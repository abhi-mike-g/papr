// @vitest-environment jsdom
// CMP-09 states: shows the status label + dot (never color alone), cycles on
// click (INT-04), disabled when not cyclable.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import StatusChip from './StatusChip.svelte';

afterEach(cleanup);

describe('StatusChip (CMP-09 / FR-025)', () => {
	it('pairs the color dot with a visible text label (NFR-04)', () => {
		render(StatusChip, { props: { status: 'needs-edit', onCycle: vi.fn() } });
		const chip = screen.getByTestId('status-chip');
		expect(chip.textContent).toContain('Needs edit');
		expect(chip.getAttribute('data-status')).toBe('needs-edit');
	});

	it('click advances one step in the cycle and reports it', async () => {
		const onCycle = vi.fn();
		render(StatusChip, { props: { status: 'todo', onCycle } });
		await fireEvent.click(screen.getByTestId('status-chip'));
		expect(onCycle).toHaveBeenCalledWith('drafting');
	});

	it('wraps: complete cycles back to todo', async () => {
		const onCycle = vi.fn();
		render(StatusChip, { props: { status: 'complete', onCycle } });
		await fireEvent.click(screen.getByTestId('status-chip'));
		expect(onCycle).toHaveBeenCalledWith('todo');
	});

	it('is disabled (display-only) without an onCycle handler', () => {
		render(StatusChip, { props: { status: 'drafting' } });
		expect((screen.getByTestId('status-chip') as HTMLButtonElement).disabled).toBe(true);
	});
});

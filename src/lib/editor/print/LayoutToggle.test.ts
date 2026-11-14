// @vitest-environment jsdom
// CMP-21 states (FR-035, INT-10): which segment reads as active, the toggle
// dispatch, and the page-setup popover — open/close, field edits, margin clamp.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import LayoutToggle from './LayoutToggle.svelte';
import { DEFAULT_PAGE_SETUP, MARGIN_MAX_MM } from './page-setup';

afterEach(cleanup);

function mount(view: 'continuous' | 'print' = 'continuous') {
	const onSetView = vi.fn();
	const onSetupChange = vi.fn();
	render(LayoutToggle, {
		props: { view, setup: DEFAULT_PAGE_SETUP, onSetView, onSetupChange }
	});
	return { onSetView, onSetupChange };
}

describe('layout toggle (CMP-21)', () => {
	it('offers both layouts and marks the active one', () => {
		mount('continuous');
		const continuous = screen.getByTestId('segment-continuous');
		const print = screen.getByTestId('segment-print');
		expect(continuous.getAttribute('aria-checked')).toBe('true');
		expect(print.getAttribute('aria-checked')).toBe('false');
		expect(print.textContent).toContain('Print layout');
	});

	it('reflects print layout as the active segment', () => {
		mount('print');
		expect(screen.getByTestId('segment-print').getAttribute('aria-checked')).toBe('true');
		expect(screen.getByTestId('segment-continuous').getAttribute('aria-checked')).toBe('false');
	});

	it('reports the picked layout', async () => {
		const { onSetView } = mount('continuous');
		await fireEvent.click(screen.getByTestId('segment-print'));
		expect(onSetView).toHaveBeenCalledWith('print');
	});

	// DR-012: both segments are editing surfaces now. A segment that still
	// advertised "read-only" or "preview" would be describing the old feature.
	it('describes both segments as places you write, not previews', () => {
		mount('continuous');
		for (const id of ['segment-continuous', 'segment-print']) {
			const title = screen.getByTestId(id).getAttribute('title') ?? '';
			expect(title.toLowerCase(), id).not.toContain('read-only');
			expect(title.toLowerCase(), id).toContain('write');
		}
	});

	// The toolbar puts "pages you write on" a few pixels from the exact
	// `⎙ Preview export`. The `≈` is what tells them apart before either is
	// opened — the same glyph the caption and every break mark carry.
	it('marks the print segment approximate, in the label and not only on hover', () => {
		mount('continuous');
		const print = screen.getByTestId('segment-print');
		expect(print.textContent).toContain('≈');
		expect(print.getAttribute('title')?.toLowerCase()).toContain('approximate');
		// Continuous has no page breaks to qualify, so it carries no marker.
		expect(screen.getByTestId('segment-continuous').textContent).not.toContain('≈');
	});
});

describe('page setup popover (CMP-21)', () => {
	it('is closed until asked for, then shows size, orientation and margins', async () => {
		mount();
		expect(screen.queryByTestId('page-setup-panel')).toBeNull();
		await fireEvent.click(screen.getByTestId('page-setup'));
		expect(screen.getByTestId('page-setup-panel')).toBeTruthy();
		expect((screen.getByTestId('page-size') as HTMLSelectElement).value).toBe('a4');
		expect((screen.getByTestId('page-orientation') as HTMLSelectElement).value).toBe('portrait');
		expect((screen.getByTestId('margin-top') as HTMLInputElement).value).toBe('20');
	});

	it('closes on Escape and returns focus to its trigger (NFR-04)', async () => {
		mount();
		const trigger = screen.getByTestId('page-setup');
		await fireEvent.click(trigger);
		await fireEvent.keyDown(window, { key: 'Escape' });
		expect(screen.queryByTestId('page-setup-panel')).toBeNull();
		expect(document.activeElement).toBe(trigger);
	});

	it('reports a size change', async () => {
		const { onSetupChange } = mount();
		await fireEvent.click(screen.getByTestId('page-setup'));
		await fireEvent.change(screen.getByTestId('page-size'), { target: { value: 'legal' } });
		expect(onSetupChange).toHaveBeenCalledWith({ ...DEFAULT_PAGE_SETUP, size: 'legal' });
	});

	it('reports an orientation change', async () => {
		const { onSetupChange } = mount();
		await fireEvent.click(screen.getByTestId('page-setup'));
		await fireEvent.change(screen.getByTestId('page-orientation'), {
			target: { value: 'landscape' }
		});
		expect(onSetupChange).toHaveBeenCalledWith({
			...DEFAULT_PAGE_SETUP,
			orientation: 'landscape'
		});
	});

	// DR-012 requires the approximate-breaks trade-off to be surfaced, not just
	// recorded in the spec. The popover is where the geometry is chosen, so it is
	// where the caveat has to appear.
	it('says in-editor page breaks are approximate, and names every consumer', async () => {
		mount();
		await fireEvent.click(screen.getByTestId('page-setup'));
		const hint = screen.getByTestId('page-setup-panel').textContent ?? '';
		expect(hint).toContain('approximate');
		expect(hint).toContain('PDF export');
	});

	it('clamps an out-of-range margin instead of reporting an invalid page', async () => {
		const { onSetupChange } = mount();
		await fireEvent.click(screen.getByTestId('page-setup'));
		await fireEvent.change(screen.getByTestId('margin-left'), { target: { value: '900' } });
		expect(onSetupChange).toHaveBeenCalledWith({
			...DEFAULT_PAGE_SETUP,
			margin: { ...DEFAULT_PAGE_SETUP.margin, left: MARGIN_MAX_MM }
		});
	});

	it('shows the clamped margin even when the clamp lands on the stored value', async () => {
		const onSetView = vi.fn();
		const onSetupChange = vi.fn();
		const atMax = {
			...DEFAULT_PAGE_SETUP,
			margin: { ...DEFAULT_PAGE_SETUP.margin, top: MARGIN_MAX_MM }
		};
		render(LayoutToggle, { props: { view: 'print', setup: atMax, onSetView, onSetupChange } });
		await fireEvent.click(screen.getByTestId('page-setup'));
		const top = screen.getByTestId('margin-top') as HTMLInputElement;
		// 50 → typed 500 clamps back to 50: the prop never changes, so nothing
		// re-renders — the field used to go on showing 500 over a 50 mm margin.
		await fireEvent.change(top, { target: { value: '500' } });
		expect(onSetupChange.mock.lastCall?.[0].margin.top).toBe(MARGIN_MAX_MM);
		expect(top.value).toBe(String(MARGIN_MAX_MM));
	});
});

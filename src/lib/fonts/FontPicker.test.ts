// @vitest-environment jsdom
// CMP-19 states: grouped by category, searchable, previewed in-face, reflects
// the current value, Default clears, keyboard-navigable (NFR-04).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import FontPicker from './FontPicker.svelte';

afterEach(cleanup);

describe('CMP-19 FontPicker (FR-034/FR-121)', () => {
	it('shows the current font, opens grouped, reflects the selection', async () => {
		render(FontPicker, { props: { value: 'roboto', onSelect: vi.fn(), label: 'Document font' } });
		const trigger = screen.getByTestId('font-picker');
		expect(trigger.textContent).toContain('Roboto');
		await fireEvent.click(trigger);
		expect(screen.getByText('Sans-serif')).toBeTruthy();
		expect(screen.getByText('Serif')).toBeTruthy();
		expect(screen.getByTestId('font-option-roboto').getAttribute('aria-selected')).toBe('true');
	});

	it('search filters the options', async () => {
		render(FontPicker, { props: { value: null, onSelect: vi.fn() } });
		await fireEvent.click(screen.getByTestId('font-picker'));
		await fireEvent.input(screen.getByTestId('font-search'), { target: { value: 'lora' } });
		expect(screen.getByTestId('font-option-lora')).toBeTruthy();
		expect(screen.queryByTestId('font-option-roboto')).toBeNull();
	});

	it('previews each option in its own face (style carries the resolved stack)', async () => {
		render(FontPicker, { props: { value: null, onSelect: vi.fn() } });
		await fireEvent.click(screen.getByTestId('font-picker'));
		expect(screen.getByTestId('font-option-inter').getAttribute('style')).toContain(
			'Inter Variable'
		);
	});

	it('selecting reports the id; Default reports null (clears)', async () => {
		const onSelect = vi.fn();
		render(FontPicker, { props: { value: 'roboto', onSelect } });
		await fireEvent.click(screen.getByTestId('font-picker'));
		await fireEvent.click(screen.getByTestId('font-option-lora'));
		expect(onSelect).toHaveBeenCalledWith('lora');
		await fireEvent.click(screen.getByTestId('font-picker'));
		await fireEvent.click(screen.getByTestId('font-option-default'));
		expect(onSelect).toHaveBeenCalledWith(null);
	});

	it('keyboard: ArrowDown then Enter selects the focused font (NFR-04)', async () => {
		const onSelect = vi.fn();
		render(FontPicker, { props: { value: null, onSelect } });
		await fireEvent.click(screen.getByTestId('font-picker'));
		const search = screen.getByTestId('font-search');
		await fireEvent.input(search, { target: { value: 'jetbrains' } });
		await fireEvent.keyDown(search, { key: 'ArrowDown' });
		await fireEvent.keyDown(search, { key: 'Enter' });
		expect(onSelect).toHaveBeenCalledWith('jetbrains-mono');
	});

	it('keyboard: searching then Enter picks the match, never falls through to Default', async () => {
		const onSelect = vi.fn();
		// Opening on Roboto parks the highlight deep in the list; filtering down to
		// one font used to leave it pointing past the end, so Enter reported null
		// (Default) and cleared the very font being searched for.
		render(FontPicker, { props: { value: 'roboto', onSelect } });
		await fireEvent.click(screen.getByTestId('font-picker'));
		const search = screen.getByTestId('font-search');
		await fireEvent.input(search, { target: { value: 'lora' } });
		expect(screen.getByTestId('font-option-lora').classList.contains('active')).toBe(true);
		await fireEvent.keyDown(search, { key: 'Enter' });
		expect(onSelect).toHaveBeenCalledExactlyOnceWith('lora');
	});

	it('keyboard: clearing the search puts the highlight back on the current font', async () => {
		render(FontPicker, { props: { value: 'roboto', onSelect: vi.fn() } });
		await fireEvent.click(screen.getByTestId('font-picker'));
		const search = screen.getByTestId('font-search');
		await fireEvent.input(search, { target: { value: 'lora' } });
		await fireEvent.input(search, { target: { value: '' } });
		expect(screen.getByTestId('font-option-roboto').classList.contains('active')).toBe(true);
	});
});

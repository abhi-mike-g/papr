// @vitest-environment jsdom
// Export menu states: closed/open, pick dispatch, busy while an export runs.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import ExportMenu from './ExportMenu.svelte';

afterEach(cleanup);

const items = [
	{ id: 'markdown', label: 'Markdown (.md)' },
	{ id: 'zip', label: 'Project backup (.zip)' }
];

describe('ExportMenu (FR-100/101)', () => {
	it('opens on click and lists every format', async () => {
		render(ExportMenu, { props: { items, onPick: vi.fn() } });
		expect(screen.queryByRole('menu')).toBeNull();
		await fireEvent.click(screen.getByTestId('export-menu'));
		expect(screen.getByRole('menu')).toBeTruthy();
		expect(screen.getByTestId('export-markdown').textContent).toContain('Markdown');
		expect(screen.getByTestId('export-zip')).toBeTruthy();
	});

	it('picking an item closes the menu and reports the id', async () => {
		const onPick = vi.fn();
		render(ExportMenu, { props: { items, onPick } });
		await fireEvent.click(screen.getByTestId('export-menu'));
		await fireEvent.click(screen.getByTestId('export-markdown'));
		expect(onPick).toHaveBeenCalledWith('markdown');
		expect(screen.queryByRole('menu')).toBeNull();
	});

	it('shows the busy state while an export is running', async () => {
		let release!: () => void;
		const onPick = vi.fn(() => new Promise<void>((resolve) => (release = resolve)));
		render(ExportMenu, { props: { items, onPick } });
		await fireEvent.click(screen.getByTestId('export-menu'));
		await fireEvent.click(screen.getByTestId('export-markdown'));
		const trigger = screen.getByTestId('export-menu') as HTMLButtonElement;
		expect(trigger.textContent).toContain('Exporting…');
		expect(trigger.disabled).toBe(true);
		release();
		await waitFor(() => expect(trigger.disabled).toBe(false));
	});
});

// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import NewChooser from './NewChooser.svelte';
import { PROJECT_TYPE_META, PROJECT_TYPE_ORDER } from '$lib/shared/project-types';

afterEach(cleanup);

describe('NewChooser (CMP-16 / SCR-02)', () => {
	it('offers all five project types, every option active', () => {
		render(NewChooser, { props: { onChoose: vi.fn(), onClose: vi.fn() } });
		for (const type of PROJECT_TYPE_ORDER) {
			const option = screen.getByTestId(`chooser-${type}`) as HTMLButtonElement;
			expect(option.disabled).toBe(false);
			expect(option.textContent).toContain(PROJECT_TYPE_META[type].label);
		}
		expect(PROJECT_TYPE_ORDER).toHaveLength(5);
	});

	it('fires onChoose with the chosen type', async () => {
		const onChoose = vi.fn();
		render(NewChooser, { props: { onChoose, onClose: vi.fn() } });
		await fireEvent.click(screen.getByTestId('chooser-latex'));
		expect(onChoose).toHaveBeenCalledWith('latex');
	});

	it('disables options while a project is being created (busy)', () => {
		render(NewChooser, { props: { onChoose: vi.fn(), onClose: vi.fn(), busy: true } });
		expect((screen.getByTestId('chooser-note') as HTMLButtonElement).disabled).toBe(true);
	});

	it('closes on backdrop click (Esc/backdrop close — SCR-02)', async () => {
		const onClose = vi.fn();
		render(NewChooser, { props: { onChoose: vi.fn(), onClose } });
		await fireEvent.click(screen.getByLabelText('Close dialog'));
		expect(onClose).toHaveBeenCalled();
	});

	it('is a labeled modal dialog', () => {
		render(NewChooser, { props: { onChoose: vi.fn(), onClose: vi.fn() } });
		const dialog = screen.getByRole('dialog');
		expect(dialog.getAttribute('aria-modal')).toBe('true');
	});
});

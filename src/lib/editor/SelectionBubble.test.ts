// @vitest-environment jsdom
// CMP-12 states: visible/hidden and per-mark active; applies marks via the
// callbacks (FR-013).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import SelectionBubble from './SelectionBubble.svelte';

afterEach(cleanup);

const marks = { bold: false, italic: false, underline: false, link: false };

function renderBubble(props: Partial<Parameters<typeof render>[1]> = {}) {
	return render(SelectionBubble, {
		props: {
			visible: true,
			x: 100,
			y: 100,
			marks,
			onMark: vi.fn(),
			onLink: vi.fn(),
			...props
		}
	});
}

describe('SelectionBubble (CMP-12 / FR-013)', () => {
	it('renders B/I/U/link when visible', () => {
		renderBubble();
		const bubble = screen.getByTestId('selection-bubble');
		expect(bubble.getAttribute('aria-hidden')).toBe('false');
		for (const id of ['bubble-bold', 'bubble-italic', 'bubble-underline', 'bubble-link']) {
			expect(screen.getByTestId(id)).toBeTruthy();
		}
	});

	it('is hidden (display none, aria-hidden) when not visible', () => {
		renderBubble({ visible: false });
		const bubble = screen.getByTestId('selection-bubble');
		expect(bubble.getAttribute('aria-hidden')).toBe('true');
		expect(bubble.classList.contains('hidden')).toBe(true);
		expect(screen.getByTestId('bubble-bold').getAttribute('tabindex')).toBe('-1');
	});

	it('reflects per-mark active state via aria-pressed', () => {
		renderBubble({ marks: { ...marks, bold: true, link: true } });
		expect(screen.getByTestId('bubble-bold').getAttribute('aria-pressed')).toBe('true');
		expect(screen.getByTestId('bubble-italic').getAttribute('aria-pressed')).toBe('false');
		expect(screen.getByTestId('bubble-link').getAttribute('aria-pressed')).toBe('true');
	});

	it('applies marks and opens the link flow', async () => {
		const onMark = vi.fn();
		const onLink = vi.fn();
		renderBubble({ onMark, onLink });
		await fireEvent.click(screen.getByTestId('bubble-bold'));
		expect(onMark).toHaveBeenCalledWith('bold');
		await fireEvent.click(screen.getByTestId('bubble-underline'));
		expect(onMark).toHaveBeenCalledWith('underline');
		await fireEvent.click(screen.getByTestId('bubble-link'));
		expect(onLink).toHaveBeenCalled();
	});
});

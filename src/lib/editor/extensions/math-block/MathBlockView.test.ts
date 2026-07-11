// @vitest-environment jsdom
// FR-060 math block states: empty (placeholder prompt) · rendered (KaTeX) ·
// error (readable, never a crash) · editing (math-field mounts, blur confirms,
// Esc cancels) · selected (Remove deletes the node). KaTeX runs for real;
// MathLive is mocked — jsdom can't host the real <math-field>.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import type { Editor } from '@tiptap/core';
import MathBlockView from './MathBlockView.svelte';
import type { BlockViewProps } from '../svelte-node-view.svelte';

vi.mock('mathlive', () => ({
	MathfieldElement: { fontsDirectory: undefined, soundsDirectory: undefined }
}));
vi.mock('mathlive/fonts.css', () => ({}));

afterEach(cleanup);

function makeProps(overrides: { latex?: string; editable?: boolean; selected?: boolean }) {
	const node = {
		attrs: { latex: overrides.latex ?? '' },
		type: { name: 'mathBlock' }
	} as unknown as BlockViewProps['block']['node'];
	const editor = { view: { hasFocus: () => false } } as unknown as Editor;
	return {
		block: {
			node,
			selected: overrides.selected ?? false,
			editable: overrides.editable ?? true
		},
		editor,
		updateAttributes: vi.fn(),
		deleteNode: vi.fn(),
		selectSelf: vi.fn(),
		exitAfter: vi.fn(),
		exitBefore: vi.fn()
	} satisfies BlockViewProps;
}

async function openField(): Promise<HTMLElement & { value: string }> {
	await fireEvent.click(screen.getByTestId('math-empty'));
	expect(screen.getByTestId('math-editing')).toBeTruthy();
	await waitFor(() => expect(document.querySelector('math-field')).toBeTruthy());
	return document.querySelector('math-field') as HTMLElement & { value: string };
}

describe('MathBlockView states (FR-060)', () => {
	it('empty: shows the placeholder prompt', () => {
		render(MathBlockView, { props: makeProps({ latex: '' }) });
		expect(screen.getByTestId('math-empty').textContent).toContain('Add math');
		expect(screen.queryByTestId('math-rendered')).toBeNull();
	});

	it('rendered: valid LaTeX becomes KaTeX markup', async () => {
		render(MathBlockView, { props: makeProps({ latex: '\\frac{a}{b}' }) });
		const rendered = await screen.findByTestId('math-rendered');
		expect(rendered.querySelector('.katex')).toBeTruthy();
	});

	it('error: invalid LaTeX shows a readable message and the source — no crash', async () => {
		render(MathBlockView, { props: makeProps({ latex: '\\frac{' }) });
		const error = await screen.findByTestId('math-error');
		expect(error.textContent).toContain("Couldn't render this math");
		// The KaTeX reason survives, trimmed of the internal prefix.
		expect(error.textContent).not.toContain('KaTeX parse error');
		expect(error.querySelector('.error-source')?.textContent).toBe('\\frac{');
	});

	it('editing: click opens the math-field; blur confirms the new source', async () => {
		const props = makeProps({ latex: '' });
		render(MathBlockView, { props });

		const field = await openField();
		field.value = 'x^{2}';
		await fireEvent.focusOut(field);

		expect(props.updateAttributes).toHaveBeenCalledWith({ latex: 'x^{2}' });
		await waitFor(() => expect(screen.queryByTestId('math-editing')).toBeNull());
	});

	it('editing: Escape cancels without writing the attr', async () => {
		const props = makeProps({ latex: '' });
		render(MathBlockView, { props });

		const field = await openField();
		field.value = 'y';
		await fireEvent.keyDown(field, { key: 'Escape' });

		expect(props.updateAttributes).not.toHaveBeenCalled();
		await waitFor(() => expect(screen.queryByTestId('math-editing')).toBeNull());
		expect(screen.getByTestId('math-empty')).toBeTruthy();
	});

	it('read-only: rendered math is not editable', async () => {
		render(MathBlockView, { props: makeProps({ latex: 'x', editable: false }) });
		const rendered = await screen.findByTestId('math-rendered');
		await fireEvent.click(rendered);
		expect(screen.queryByTestId('math-editing')).toBeNull();
	});

	it('selected: the Remove affordance deletes the node', async () => {
		const props = makeProps({ latex: 'x', selected: true });
		render(MathBlockView, { props });
		await fireEvent.click(await screen.findByTestId('math-remove'));
		expect(props.deleteNode).toHaveBeenCalled();
	});
});

// @vitest-environment jsdom
// FR-061 code block header states: language select (change writes the attr),
// vim toggle (reflects the shared SETTING_VIM and flips every open block),
// read-only label. CodeMirror itself is mocked — these are header contracts;
// the wiring assertions (onChange → history:false) cover the DR-008 guardrail.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import type { Editor } from '@tiptap/core';
import CodeBlockView from './CodeBlockView.svelte';
import { getVimState } from './vim-setting.svelte';
import type { BlockViewProps } from '../svelte-node-view.svelte';
import { SETTING_VIM, getSetting } from '$lib/persistence/settings-repo';

const mocks = vi.hoisted(() => {
	interface CapturedOptions {
		onChange(doc: string): void;
		onExit(direction: 'up' | 'down' | 'escape'): void;
		onDeleteEmpty(): void;
	}
	const handle = {
		view: {},
		setLanguage: vi.fn(async () => {}),
		setVim: vi.fn(async () => {}),
		setReadOnly: vi.fn(),
		setDoc: vi.fn(),
		focus: vi.fn(),
		destroy: vi.fn()
	};
	const captured: { options: CapturedOptions | null } = { options: null };
	return {
		handle,
		captured,
		createCodeEditor: vi.fn((options: CapturedOptions) => {
			captured.options = options;
			return handle;
		})
	};
});

vi.mock('./codemirror-setup', () => ({ createCodeEditor: mocks.createCodeEditor }));

afterEach(cleanup);
beforeEach(() => {
	// Each test asserts against ITS mount's captured options, never a stale one.
	mocks.captured.options = null;
	vi.clearAllMocks();
});

function makeProps(overrides: {
	language?: string;
	code?: string;
	editable?: boolean;
	selected?: boolean;
}) {
	const node = {
		attrs: { language: overrides.language ?? 'plaintext', code: overrides.code ?? '' },
		type: { name: 'codeBlock' }
	} as unknown as BlockViewProps['block']['node'];
	const editor = { view: { hasFocus: () => false }, isEditable: true } as unknown as Editor;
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

describe('CodeBlockView header (FR-061)', () => {
	it('shows the language select and writes a change back to the attr', async () => {
		const props = makeProps({ language: 'javascript' });
		render(CodeBlockView, { props });

		const select = (await screen.findByTestId('code-language')) as HTMLSelectElement;
		expect(select.value).toBe('javascript');

		await fireEvent.change(select, { target: { value: 'python' } });
		expect(props.updateAttributes).toHaveBeenCalledWith({ language: 'python' });
	});

	it('loads the language pack for the current attr on mount', async () => {
		render(CodeBlockView, { props: makeProps({ language: 'rust' }) });
		await waitFor(() => expect(mocks.handle.setLanguage).toHaveBeenCalledWith('rust'));
	});

	it('read-only: no select or vim toggle, just the language label', async () => {
		render(CodeBlockView, { props: makeProps({ language: 'python', editable: false }) });
		await waitFor(() => expect(screen.queryByTestId('code-loading')).toBeNull());
		expect(screen.queryByTestId('code-language')).toBeNull();
		expect(screen.queryByTestId('vim-toggle')).toBeNull();
		expect(screen.getByText('Python')).toBeTruthy();
	});

	it('syncs code changes from the widget with history:false (DR-008 guardrail)', async () => {
		const props = makeProps({ code: 'start' });
		render(CodeBlockView, { props });
		await waitFor(() => expect(mocks.captured.options).not.toBeNull());

		mocks.captured.options!.onChange('start + more');
		expect(props.updateAttributes).toHaveBeenCalledWith(
			{ code: 'start + more' },
			{ history: false }
		);
	});

	it('boundary callbacks leave or delete the block', async () => {
		const props = makeProps({});
		render(CodeBlockView, { props });
		await waitFor(() => expect(mocks.captured.options).not.toBeNull());

		mocks.captured.options!.onExit('down');
		expect(props.exitAfter).toHaveBeenCalled();
		mocks.captured.options!.onExit('up');
		expect(props.exitBefore).toHaveBeenCalled();
		mocks.captured.options!.onDeleteEmpty();
		expect(props.deleteNode).toHaveBeenCalled();
	});

	// The vim stories share one module-level state (that is the feature under
	// test) — they run in order as one session.
	it('vim toggle starts from the persisted setting (off) and flips it on', async () => {
		render(CodeBlockView, { props: makeProps({}) });
		const toggle = await screen.findByTestId('vim-toggle');
		expect(toggle.getAttribute('aria-pressed')).toBe('false');

		await fireEvent.click(toggle);
		await waitFor(() => expect(toggle.getAttribute('aria-pressed')).toBe('true'));
		// Persisted through the settings repo under the well-known key.
		await waitFor(async () => expect(await getSetting(SETTING_VIM, false)).toBe(true));
		// The widget reacts too — vim mode reconfigures live.
		await waitFor(() => expect(mocks.handle.setVim).toHaveBeenCalledWith(true));
	});

	it('every open block shares the vim setting: toggling one flips the others', async () => {
		// Still on from the previous story — the state is module-shared.
		expect(getVimState().enabled).toBe(true);
		const first = render(CodeBlockView, { props: makeProps({}) });
		const second = render(CodeBlockView, { props: makeProps({}) });

		const toggles = [
			...first.container.querySelectorAll('[data-testid="vim-toggle"]'),
			...second.container.querySelectorAll('[data-testid="vim-toggle"]')
		];
		expect(toggles).toHaveLength(2);
		// Both blocks read the shared state.
		for (const t of toggles) expect(t.getAttribute('aria-pressed')).toBe('true');

		await fireEvent.click(toggles[0]);
		await waitFor(() => {
			for (const t of toggles) expect(t.getAttribute('aria-pressed')).toBe('false');
		});
		await waitFor(async () => expect(await getSetting(SETTING_VIM, true)).toBe(false));
	});
});

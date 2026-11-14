// @vitest-environment jsdom
// TypesetMode wiring (SCR-05): the engine lifecycle effect and the CodeMirror
// effect must be one-shot per (project, engine) / per file — both previously
// looped by tracking state their own async continuations write (the engine
// spawn loop killed the tab; the editor was torn down per keystroke).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import type {
	CodeEditorHandle,
	CodeEditorOptions
} from '$lib/editor/extensions/code-block/codemirror-setup';
import type { CompileOutput, CompilerEngine, EngineId } from './engine';
import type { DocumentRecord, ProjectRecord } from '$lib/shared/types';

const mocks = vi.hoisted(() => ({
	loadEngine: vi.fn(),
	createCodeEditor: vi.fn(),
	runProjectBackup: vi.fn(async () => {})
}));

vi.mock('$lib/editor/export/actions', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/editor/export/actions')>()),
	runProjectBackup: mocks.runProjectBackup
}));

vi.mock('./engine', async (importOriginal) => ({
	...(await importOriginal<typeof import('./engine')>()),
	loadEngine: mocks.loadEngine
}));

vi.mock('$lib/editor/extensions/code-block/codemirror-setup', () => ({
	createCodeEditor: mocks.createCodeEditor
}));

vi.mock('$lib/persistence/document-repo', () => ({
	listDocumentsByProject: vi.fn(async (): Promise<DocumentRecord[]> => [
		{
			id: 'doc-main',
			projectId: 'proj-1',
			parentId: null,
			order: 0,
			title: 'main.typ',
			type: 'typeset-file',
			engine: 'typst',
			content: '= Hello\n',
			synopsis: '',
			label: null,
			status: 'todo'
		} as unknown as DocumentRecord
	]),
	createDocument: vi.fn(async (input: Partial<DocumentRecord>) => ({
		...input,
		id: 'doc-new'
	})),
	saveContent: vi.fn(async () => {}),
	updateDocument: vi.fn(async () => {}),
	deleteDocument: vi.fn(async () => {})
}));

vi.mock('$lib/persistence/project-repo', () => ({
	updateProject: vi.fn(async () => {})
}));

const project = {
	id: 'proj-1',
	name: 'Thesis',
	type: 'typst',
	folderId: null,
	tags: [],
	createdAt: 1,
	updatedAt: 1,
	metadata: {}
} as unknown as ProjectRecord;

const disposeSpy = vi.fn();
const compileSpy = vi.fn(async (): Promise<CompileOutput> => ({
	ok: true,
	svg: '<svg data-ok="1"></svg>',
	diagnostics: []
}));

function makeEngine(id: EngineId): CompilerEngine {
	return { id, compile: compileSpy, dispose: disposeSpy };
}

beforeEach(() => {
	vi.clearAllMocks();
	mocks.loadEngine.mockImplementation(async (id: EngineId) => makeEngine(id));
	mocks.createCodeEditor.mockImplementation((): Partial<CodeEditorHandle> => ({
		setLanguage: vi.fn(async () => {}),
		setVim: vi.fn(async () => {}),
		setDoc: vi.fn(),
		focus: vi.fn(),
		destroy: vi.fn()
	}));
});

afterEach(cleanup);

async function renderMode() {
	const utils = render((await import('./TypesetMode.svelte')).default, {
		props: { project }
	});
	await waitFor(() => expect(screen.getByTestId('preview-svg')).toBeTruthy());
	return utils;
}

describe('TypesetMode effect lifecycles (FR-051, NFR-01)', () => {
	it('loads the engine exactly once per project — no dispose/reload loop', async () => {
		const { unmount } = await renderMode();
		// Let any wrongly-scheduled effect re-runs drain before counting.
		await new Promise((resolve) => setTimeout(resolve, 100));
		expect(mocks.loadEngine).toHaveBeenCalledTimes(1);
		expect(disposeSpy).not.toHaveBeenCalled();
		unmount();
		expect(disposeSpy).toHaveBeenCalledTimes(1);
	});

	it('keystrokes update the buffer without recreating the editor', async () => {
		const { unmount } = await renderMode();
		await waitFor(() => expect(mocks.createCodeEditor).toHaveBeenCalledTimes(1));
		const options = mocks.createCodeEditor.mock.calls[0][0] as CodeEditorOptions;
		options.onChange?.('= Hello edited\n');
		options.onChange?.('= Hello edited more\n');
		await new Promise((resolve) => setTimeout(resolve, 100));
		expect(mocks.createCodeEditor).toHaveBeenCalledTimes(1);
		unmount();
	});

	it('the source editor honours the shared vim setting, and follows it live (FR-122)', async () => {
		const { setVimEnabled } = await import('$lib/editor/extensions/code-block/vim-setting.svelte');
		await setVimEnabled(true);
		const { unmount } = await renderMode();
		await waitFor(() => expect(mocks.createCodeEditor).toHaveBeenCalledTimes(1));
		const handle = mocks.createCodeEditor.mock.results[0]!.value as CodeEditorHandle;
		// Settings promises vim "in code blocks and the typeset editor" — this
		// editor used to ignore the setting entirely.
		await waitFor(() => expect(handle.setVim).toHaveBeenLastCalledWith(true));

		await setVimEnabled(false);
		await waitFor(() => expect(handle.setVim).toHaveBeenLastCalledWith(false));
		// Toggling is a reconfigure, never a new editor (undo history survives).
		expect(mocks.createCodeEditor).toHaveBeenCalledTimes(1);
		unmount();
	});

	it('a backup flushes the pending source first (FR-112)', async () => {
		const { saveContent } = await import('$lib/persistence/document-repo');
		const { unmount } = await renderMode();
		await waitFor(() => expect(mocks.createCodeEditor).toHaveBeenCalledTimes(1));
		const options = mocks.createCodeEditor.mock.calls[0]![0] as CodeEditorOptions;
		// Typed a moment ago: still inside the 500 ms autosave debounce.
		options.onChange?.('= Just typed\n');
		expect(saveContent).not.toHaveBeenCalled();

		await fireEvent.click(screen.getByTestId('export-menu'));
		await fireEvent.click(screen.getByTestId('export-zip'));

		await waitFor(() => expect(mocks.runProjectBackup).toHaveBeenCalledTimes(1));
		// The backup reads storage — the edit has to be there before it starts.
		expect(saveContent).toHaveBeenCalledWith('doc-main', '= Just typed\n');
		expect(vi.mocked(saveContent).mock.invocationCallOrder[0]!).toBeLessThan(
			mocks.runProjectBackup.mock.invocationCallOrder[0]!
		);
		unmount();
	});
});

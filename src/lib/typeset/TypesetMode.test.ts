// @vitest-environment jsdom
// TypesetMode wiring (SCR-05): the engine lifecycle effect and the CodeMirror
// effect must be one-shot per (project, engine) / per file — both previously
// looped by tracking state their own async continuations write (the engine
// spawn loop killed the tab; the editor was torn down per keystroke).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/svelte';
import type {
	CodeEditorHandle,
	CodeEditorOptions
} from '$lib/editor/extensions/code-block/codemirror-setup';
import type { CompileOutput, CompilerEngine, EngineId } from './engine';
import type { DocumentRecord, ProjectRecord } from '$lib/shared/types';

const mocks = vi.hoisted(() => ({
	loadEngine: vi.fn(),
	createCodeEditor: vi.fn()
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
});

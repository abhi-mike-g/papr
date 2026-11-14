// CodeMirror 6 assembly for the code block (FR-061). This module is the lazy
// boundary (NFR-01): ONLY ever `import()`ed dynamically — importing it (or any
// @codemirror/*) statically from main-bundle code is a bug. Language packs and
// the vim binding lazy-load again on top, per selection.
import { Compartment, EditorState, type Extension } from '@codemirror/state';
import { EditorView, keymap, lineNumbers } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { HighlightStyle, bracketMatching, syntaxHighlighting } from '@codemirror/language';
import { tags } from '@lezer/highlight';
import { loadLanguageExtension } from './language-loaders';

export interface CodeEditorOptions {
	parent: HTMLElement;
	doc: string;
	readOnly: boolean;
	onChange(doc: string): void;
	/**
	 * Caret left the block: boundary arrows or Escape. Omit both callbacks for
	 * standalone editors (the typeset IDE) — no boundary keymap is installed.
	 */
	onExit?(direction: 'up' | 'down' | 'escape'): void;
	/** Backspace in an empty document — delete the block. */
	onDeleteEmpty?(): void;
}

export interface CodeEditorHandle {
	view: EditorView;
	setLanguage(id: string): Promise<void>;
	setVim(enabled: boolean): Promise<void>;
	setReadOnly(readOnly: boolean): void;
	setDoc(doc: string): void;
	focus(): void;
	destroy(): void;
}

// Syntax colors from the canonical tokens only — they track light/dark
// automatically. The palette is deliberately narrow (restraint, Design.md §2).
const paprHighlight = HighlightStyle.define([
	{ tag: [tags.keyword, tags.operatorKeyword, tags.modifier], color: 'var(--accent)' },
	{ tag: [tags.string, tags.special(tags.string), tags.regexp], color: 'var(--status-complete)' },
	{ tag: [tags.comment, tags.meta], color: 'var(--text-soft)', fontStyle: 'italic' },
	{ tag: [tags.number, tags.bool, tags.atom, tags.literal], color: 'var(--status-needs-edit)' },
	{ tag: [tags.typeName, tags.className, tags.tagName], color: 'var(--status-todo)' },
	{
		tag: [tags.function(tags.variableName), tags.definition(tags.variableName)],
		color: 'var(--text)'
	},
	{ tag: [tags.heading, tags.strong], fontWeight: '700' },
	{ tag: tags.emphasis, fontStyle: 'italic' }
]);

const paprTheme = EditorView.theme({
	'&': {
		backgroundColor: 'var(--fill)',
		color: 'var(--text)',
		fontSize: 'var(--fs-200)',
		borderRadius: '0 0 var(--radius) var(--radius)'
	},
	'.cm-content': {
		fontFamily: 'var(--font-mono)',
		caretColor: 'var(--text)',
		padding: '0.5rem 0'
	},
	'.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: 'var(--lh-normal)' },
	'.cm-gutters': {
		backgroundColor: 'var(--fill)',
		color: 'var(--text-soft)',
		border: 'none'
	},
	'.cm-activeLine': { backgroundColor: 'transparent' },
	'&.cm-focused': { outline: 'none' },
	'.cm-selectionBackground, &.cm-focused .cm-selectionBackground': {
		backgroundColor: 'var(--accent-soft)'
	},
	'.cm-cursor': { borderLeftColor: 'var(--text)' }
});

export function createCodeEditor(options: CodeEditorOptions): CodeEditorHandle {
	const language = new Compartment();
	const vim = new Compartment();
	const readOnly = new Compartment();

	const onExit = options.onExit;
	const onDeleteEmpty = options.onDeleteEmpty;
	const boundaryKeys =
		onExit && onDeleteEmpty
			? keymap.of([
					{
						key: 'Escape',
						run: () => {
							onExit('escape');
							return true;
						}
					},
					{
						key: 'ArrowDown',
						run: (view) => {
							const { state } = view;
							const line = state.doc.lineAt(state.selection.main.head);
							if (line.number !== state.doc.lines) return false;
							onExit('down');
							return true;
						}
					},
					{
						key: 'ArrowUp',
						run: (view) => {
							const { state } = view;
							const line = state.doc.lineAt(state.selection.main.head);
							if (line.number !== 1) return false;
							onExit('up');
							return true;
						}
					},
					{
						key: 'Backspace',
						run: (view) => {
							if (view.state.doc.length > 0) return false;
							onDeleteEmpty();
							return true;
						}
					}
				])
			: [];

	const view = new EditorView({
		parent: options.parent,
		state: EditorState.create({
			doc: options.doc,
			extensions: [
				// vim() must precede other keymaps to take precedence when active.
				vim.of([]),
				boundaryKeys,
				history(),
				keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
				lineNumbers(),
				bracketMatching(),
				language.of([]),
				syntaxHighlighting(paprHighlight, { fallback: true }),
				paprTheme,
				readOnly.of([
					EditorState.readOnly.of(options.readOnly),
					EditorView.editable.of(!options.readOnly)
				]),
				EditorView.updateListener.of((update) => {
					if (update.docChanged) options.onChange(update.state.doc.toString());
				})
			]
		})
	});

	let langSeq = 0;
	let vimSeq = 0;
	let vimLoaded: Extension | null = null;

	return {
		view,
		async setLanguage(id: string) {
			const seq = ++langSeq;
			const ext = (await loadLanguageExtension(id)) ?? [];
			// A newer selection won while this pack loaded — drop this one.
			if (seq !== langSeq) return;
			view.dispatch({ effects: language.reconfigure(ext) });
		},
		async setVim(enabled: boolean) {
			const seq = ++vimSeq;
			if (enabled && !vimLoaded) {
				vimLoaded = (await import('@replit/codemirror-vim')).vim();
			}
			// A newer toggle won while the binding loaded — drop this one, or
			// "on then off" would end with vim on.
			if (seq !== vimSeq) return;
			view.dispatch({ effects: vim.reconfigure(enabled && vimLoaded ? vimLoaded : []) });
		},
		setReadOnly(value: boolean) {
			view.dispatch({
				effects: readOnly.reconfigure([
					EditorState.readOnly.of(value),
					EditorView.editable.of(!value)
				])
			});
		},
		setDoc(doc: string) {
			if (doc === view.state.doc.toString()) return;
			view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: doc } });
		},
		focus() {
			view.focus();
		},
		destroy() {
			view.destroy();
		}
	};
}

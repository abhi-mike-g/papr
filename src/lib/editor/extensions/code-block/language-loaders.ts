// FR-061 CodeMirror language loaders — the LAZY highlighting packs, split out
// of the metadata registry (`languages.ts`) so the code-block node's
// serialization (and thus the export worker) never pulls a CodeMirror pack or
// the typst-syntax wasm into its bundle (NFR-01). Every pack is a dynamic
// import; this module is reached only from the CodeMirror view setup.
import type { Extension } from '@codemirror/state';

async function legacyMode(load: () => Promise<{ mode: unknown }>): Promise<Extension> {
	const [{ StreamLanguage }, { mode }] = await Promise.all([
		import('@codemirror/language'),
		load()
	]);
	return StreamLanguage.define(mode as Parameters<typeof StreamLanguage.define>[0]);
}

const LOADERS: Record<string, () => Promise<Extension>> = {
	javascript: async () => (await import('@codemirror/lang-javascript')).javascript(),
	typescript: async () =>
		(await import('@codemirror/lang-javascript')).javascript({ typescript: true }),
	python: async () => (await import('@codemirror/lang-python')).python(),
	rust: async () => (await import('@codemirror/lang-rust')).rust(),
	c: async () => (await import('@codemirror/lang-cpp')).cpp(),
	cpp: async () => (await import('@codemirror/lang-cpp')).cpp(),
	html: async () => (await import('@codemirror/lang-html')).html(),
	css: async () => (await import('@codemirror/lang-css')).css(),
	json: async () => (await import('@codemirror/lang-json')).json(),
	bash: () =>
		legacyMode(async () => ({ mode: (await import('@codemirror/legacy-modes/mode/shell')).shell })),
	latex: () =>
		legacyMode(async () => ({ mode: (await import('@codemirror/legacy-modes/mode/stex')).stex })),
	// Wrapped: the package's own typst() wedges the editor when the
	// typst-syntax wasm panics mid-transaction (see typst-resilient.ts).
	typst: async () => (await import('./typst-resilient')).resilientTypst()
};

/**
 * Load the CodeMirror highlighting extension for a language id, or null when
 * the language has no pack (plaintext / unknown). Called on language selection.
 */
export async function loadLanguageExtension(id: string): Promise<Extension | null> {
	const loader = LOADERS[id];
	return loader ? await loader() : null;
}

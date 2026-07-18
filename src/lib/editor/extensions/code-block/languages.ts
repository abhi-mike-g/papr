// FR-061 language registry. This module stays in the main bundle, so it must
// import NOTHING from CodeMirror at runtime — each pack loads lazily via its
// `load()` on selection (NFR-01). Type imports are erased at compile time.
// `typst` and `latex` here are SYNTAX HIGHLIGHTING only — no math/typeset
// crossover (DR-006).
import type { Extension } from '@codemirror/state';

export interface CodeLanguageDef {
	id: string;
	label: string;
	/** Input-rule / matching aliases (```ts, ```sh …). */
	aliases?: string[];
	/** Absent for plaintext: no highlighting extension. */
	load?: () => Promise<Extension>;
}

async function legacyMode(load: () => Promise<{ mode: unknown }>): Promise<Extension> {
	const [{ StreamLanguage }, { mode }] = await Promise.all([
		import('@codemirror/language'),
		load()
	]);
	return StreamLanguage.define(mode as Parameters<typeof StreamLanguage.define>[0]);
}

export const CODE_LANGUAGES: CodeLanguageDef[] = [
	{ id: 'plaintext', label: 'Plain text', aliases: ['text', 'txt'] },
	{
		id: 'javascript',
		label: 'JavaScript',
		aliases: ['js'],
		load: async () => (await import('@codemirror/lang-javascript')).javascript()
	},
	{
		id: 'typescript',
		label: 'TypeScript',
		aliases: ['ts'],
		load: async () => (await import('@codemirror/lang-javascript')).javascript({ typescript: true })
	},
	{
		id: 'python',
		label: 'Python',
		aliases: ['py'],
		load: async () => (await import('@codemirror/lang-python')).python()
	},
	{
		id: 'rust',
		label: 'Rust',
		aliases: ['rs'],
		load: async () => (await import('@codemirror/lang-rust')).rust()
	},
	{
		id: 'c',
		label: 'C',
		load: async () => (await import('@codemirror/lang-cpp')).cpp()
	},
	{
		id: 'cpp',
		label: 'C++',
		aliases: ['c++', 'cc'],
		load: async () => (await import('@codemirror/lang-cpp')).cpp()
	},
	{
		id: 'html',
		label: 'HTML',
		load: async () => (await import('@codemirror/lang-html')).html()
	},
	{
		id: 'css',
		label: 'CSS',
		load: async () => (await import('@codemirror/lang-css')).css()
	},
	{
		id: 'json',
		label: 'JSON',
		load: async () => (await import('@codemirror/lang-json')).json()
	},
	{
		id: 'bash',
		label: 'Bash',
		aliases: ['sh', 'shell', 'zsh'],
		load: () =>
			legacyMode(async () => ({
				mode: (await import('@codemirror/legacy-modes/mode/shell')).shell
			}))
	},
	{
		id: 'latex',
		label: 'LaTeX',
		aliases: ['tex'],
		load: () =>
			legacyMode(async () => ({ mode: (await import('@codemirror/legacy-modes/mode/stex')).stex }))
	},
	{
		id: 'typst',
		label: 'Typst',
		aliases: ['typ'],
		// Wrapped: the package's own typst() wedges the editor when the
		// typst-syntax wasm panics mid-transaction (see typst-resilient.ts).
		load: async () => (await import('./typst-resilient')).resilientTypst()
	}
];

export const DEFAULT_LANGUAGE = 'plaintext';

export function languageById(id: string): CodeLanguageDef | undefined {
	return CODE_LANGUAGES.find((def) => def.id === id);
}

/** Resolve a ```fence alias (e.g. "ts", "sh") to a registered language id. */
export function languageForAlias(alias: string): string {
	const a = alias.trim().toLowerCase();
	if (a === '') return DEFAULT_LANGUAGE;
	const hit = CODE_LANGUAGES.find((def) => def.id === a || def.aliases?.includes(a));
	return hit?.id ?? DEFAULT_LANGUAGE;
}

// FR-061 language registry — METADATA ONLY (id / label / aliases). The
// code-block node imports this for its markdown/HTML serialization, and the
// export worker bundles that node — so this module (and everything it imports)
// must stay free of CodeMirror runtime code, or the worker's iife bundle drags
// in language packs and the typst-syntax wasm (NFR-01). The lazy highlighting
// extensions live in `language-loaders.ts`, imported only by the CodeMirror
// view. `typst`/`latex` here are SYNTAX HIGHLIGHTING ids only — no math/typeset
// crossover (DR-006).

export interface CodeLanguageDef {
	id: string;
	label: string;
	/** Input-rule / fence aliases (```ts, ```sh …). */
	aliases?: string[];
}

export const CODE_LANGUAGES: CodeLanguageDef[] = [
	{ id: 'plaintext', label: 'Plain text', aliases: ['text', 'txt'] },
	{ id: 'javascript', label: 'JavaScript', aliases: ['js'] },
	{ id: 'typescript', label: 'TypeScript', aliases: ['ts'] },
	{ id: 'python', label: 'Python', aliases: ['py'] },
	{ id: 'rust', label: 'Rust', aliases: ['rs'] },
	{ id: 'c', label: 'C' },
	{ id: 'cpp', label: 'C++', aliases: ['c++', 'cc'] },
	{ id: 'html', label: 'HTML' },
	{ id: 'css', label: 'CSS' },
	{ id: 'json', label: 'JSON' },
	{ id: 'bash', label: 'Bash', aliases: ['sh', 'shell', 'zsh'] },
	{ id: 'latex', label: 'LaTeX', aliases: ['tex'] },
	{ id: 'typst', label: 'Typst', aliases: ['typ'] }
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

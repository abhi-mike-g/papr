// FR-061 language registry: fence-alias resolution feeds the ```lang input
// rule; every entry keeps its lazy-load contract (no eager CodeMirror).
import { describe, expect, it } from 'vitest';
import { CODE_LANGUAGES, DEFAULT_LANGUAGE, languageById, languageForAlias } from './languages';
import { loadLanguageExtension } from './language-loaders';

describe('code languages (FR-061)', () => {
	it('covers the starter set from the FR', () => {
		const ids = CODE_LANGUAGES.map((l) => l.id);
		for (const id of [
			'plaintext',
			'javascript',
			'typescript',
			'python',
			'rust',
			'c',
			'cpp',
			'html',
			'css',
			'json',
			'bash',
			'latex',
			'typst'
		]) {
			expect(ids).toContain(id);
		}
	});

	it('resolves fence aliases to registered ids', () => {
		expect(languageForAlias('ts')).toBe('typescript');
		expect(languageForAlias('js')).toBe('javascript');
		expect(languageForAlias('py')).toBe('python');
		expect(languageForAlias('sh')).toBe('bash');
		expect(languageForAlias('TEX')).toBe('latex');
		expect(languageForAlias('c++')).toBe('cpp');
		expect(languageForAlias('typescript')).toBe('typescript');
	});

	it('falls back to plaintext for unknown or empty aliases', () => {
		expect(languageForAlias('')).toBe(DEFAULT_LANGUAGE);
		expect(languageForAlias('  ')).toBe(DEFAULT_LANGUAGE);
		expect(languageForAlias('cobol')).toBe(DEFAULT_LANGUAGE);
	});

	it('looks up definitions by id', () => {
		expect(languageById('python')?.label).toBe('Python');
		expect(languageById('nope')).toBeUndefined();
	});

	it('has no highlighter to load for plaintext (loaders split, NFR-01)', async () => {
		// The null path never touches CodeMirror — no pack is dynamically imported.
		expect(await loadLanguageExtension('plaintext')).toBeNull();
		expect(await loadLanguageExtension('nope')).toBeNull();
	});
});

// @vitest-environment jsdom
// FR-035 / DR-012 — the type-scale defect, made unrepeatable.
//
// The bug was never a wrong number; it was TWO places deciding the number. So
// these tests do not assert "16px" and call it done — they assert that every
// place that resolves document type still names the same tokens, and that the
// standalone fallbacks still equal the shipped defaults. Editing one side alone
// fails here rather than in a screenshot three weeks later.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
	DOC_BLOCK_GAP,
	DOC_HEADING_SCALE,
	DOC_LIST_INDENT,
	DOC_TYPE_FALLBACK,
	PAGED_DOC_SELECTORS,
	docTypeScaleCss
} from './doc-type-scale';
import { DOC_CSS } from './export/render';
import { TYPOGRAPHY_DEFAULTS } from '$lib/settings/typography.svelte';

const source = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');
// Comments stripped first: app.css documents `--font-doc-default` in prose
// above the declaration, and a naive match reads the paragraph, not the value.
const APP_CSS = source('src/app.css').replace(/\/\*[\s\S]*?\*\//g, '');
const EDITOR = source('src/lib/editor/RichTextEditor.svelte');

/** The value of a custom property as declared in `:root` (first declaration wins). */
function token(name: string): string {
	const match = new RegExp(`${name}:\\s*([^;]+);`).exec(APP_CSS);
	if (!match) throw new Error(`token ${name} not found in app.css`);
	return match[1]!.trim();
}

describe('fallbacks track the shipped defaults', () => {
	// Every consumer renders inside the app shell today, so the fallbacks are a
	// guard rather than a live path — but a guard that has to degrade to the type
	// papr actually ships, or a future consumer outside the shell silently
	// invents a third scale.
	it('falls back to the FR-121 typography defaults', () => {
		expect(DOC_TYPE_FALLBACK.fontSize).toBe(`${TYPOGRAPHY_DEFAULTS.fontSize}px`);
		expect(DOC_TYPE_FALLBACK.lineHeight).toBe(String(TYPOGRAPHY_DEFAULTS.lineHeight));
	});

	it('falls back to the document face app.css declares', () => {
		expect(DOC_TYPE_FALLBACK.fontFamily).toBe(token('--font-doc-default'));
	});

	// `--editor-fs` defaults to `--fs-400` (1rem) and `--editor-lh` to
	// `--lh-loose`; if either token were retuned without the fallback following,
	// the app and a standalone export would part company.
	it('agrees with the token defaults app.css declares', () => {
		expect(token('--fs-400')).toBe('1rem');
		expect(token('--lh-loose')).toBe(String(TYPOGRAPHY_DEFAULTS.lineHeight));
		expect(token('--editor-fs')).toBe('var(--fs-400)');
		expect(token('--editor-lh')).toBe('var(--lh-loose)');
		// 1rem is 16px at the browser default root size — the same number as the
		// px fallback, which is the point.
		expect(TYPOGRAPHY_DEFAULTS.fontSize).toBe(16);
	});
});

describe('both surfaces name the same tokens', () => {
	const css = docTypeScaleCss(PAGED_DOC_SELECTORS);

	it('binds the paged surface to --editor-fs / --editor-lh / --font-doc-default', () => {
		expect(css).toContain('font-size: var(--editor-fs,');
		expect(css).toContain('line-height: var(--editor-lh,');
		expect(css).toContain('font-family: var(--font-doc-default,');
	});

	// The editor's own rules live in a Svelte `<style>` block, which no TS module
	// can import — so assert on the source. This is the join that broke.
	it('binds the editor surface to the very same tokens', () => {
		const prose = /:global\(\.papr-prose\)\s*\{([^}]*)\}/.exec(EDITOR);
		expect(prose, '.papr-prose rule not found in RichTextEditor.svelte').not.toBeNull();
		const rule = prose![1]!;
		expect(rule).toContain('font-size: var(--editor-fs)');
		expect(rule).toContain('line-height: var(--editor-lh)');
		expect(rule).toContain('font-family: var(--font-doc-default)');
	});

	it('keeps one heading ladder, in em off the resolved body size', () => {
		for (const [tag, size] of Object.entries(DOC_HEADING_SCALE)) {
			expect(css, `paged ${tag}`).toContain(`${tag} { font-size: ${size}; }`);
			const rule = new RegExp(`:global\\(\\.papr-prose ${tag}\\)\\s*\\{([^}]*)\\}`).exec(EDITOR);
			expect(rule, `editor ${tag} rule not found`).not.toBeNull();
			expect(rule![1], `editor ${tag}`).toContain(`font-size: ${size}`);
		}
	});

	it('scales headings in em, never a second absolute scale', () => {
		for (const size of Object.values(DOC_HEADING_SCALE)) expect(size).toMatch(/em$/);
	});

	// papr's shell loads Tailwind, whose preflight zeroes block margins and
	// strips list markers — from the paged output too, since it renders inside
	// that shell. The editor restores both; the paged pipeline restored neither,
	// so PDFs exported with paragraphs run together and bullets missing.
	it('restores the block rhythm Tailwind preflight strips, matching the editor', () => {
		expect(css).toContain(`> * + * { margin-top: ${DOC_BLOCK_GAP}; }`);
		const rule = /:global\(\.papr-prose > \* \+ \*\)\s*\{([^}]*)\}/.exec(EDITOR);
		expect(rule, '.papr-prose > * + * rule not found').not.toBeNull();
		expect(rule![1]).toContain(`margin-top: ${DOC_BLOCK_GAP}`);
	});

	it('restores list markers and indent, matching the editor', () => {
		expect(css).toContain(`ul { list-style: disc; padding-left: ${DOC_LIST_INDENT}; }`);
		expect(css).toContain(`ol { list-style: decimal; padding-left: ${DOC_LIST_INDENT}; }`);
		for (const [tag, style] of [
			['ul', 'disc'],
			['ol', 'decimal']
		]) {
			const rule = new RegExp(`:global\\(\\.papr-prose ${tag}\\)\\s*\\{([^}]*)\\}`).exec(EDITOR);
			expect(rule, `editor ${tag} rule not found`).not.toBeNull();
			expect(rule![1]).toContain(`list-style: ${style}`);
			expect(rule![1]).toContain(`padding-left: ${DOC_LIST_INDENT}`);
		}
	});

	// The list rules land AFTER DOC_CSS's task-list exception, so without a
	// higher-specificity re-assert a checklist would sprout bullets.
	it('keeps task lists free of discs despite following DOC_CSS in the cascade', () => {
		expect(DOC_CSS).toContain("ul[data-type='taskList']");
		const listRule = css.indexOf('ul { list-style: disc');
		const taskRule = css.indexOf("ul[data-type='taskList'] { list-style: none");
		expect(taskRule).toBeGreaterThan(listRule);
	});
});

describe('the paged surface out-specifies the export stylesheet', () => {
	// The original defect in one assertion: DOC_CSS styles document type on a
	// bare `main`, so the paged override must beat it on specificity AND must
	// also land on paged.js's own container, which is the element guaranteed to
	// exist in paged output.
	it('targets both the emitted wrapper and paged.js own container', () => {
		expect(PAGED_DOC_SELECTORS).toContain('main.papr-doc');
		expect(PAGED_DOC_SELECTORS).toContain('.pagedjs_page_content');
	});

	it('is more specific than the bare `main` rule it must override', () => {
		expect(DOC_CSS).toMatch(/^main \{/m);
		expect(docTypeScaleCss(PAGED_DOC_SELECTORS)).toContain('main.papr-doc');
	});

	it('emits every selector for both the body scale and the headings', () => {
		const css = docTypeScaleCss(['x', 'y']);
		expect(css).toContain('x, y {');
		expect(css).toContain('x h1, x h2, x h3, x h4, y h1, y h2, y h3, y h4');
	});
});

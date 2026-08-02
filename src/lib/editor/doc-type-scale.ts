// The ONE resolution of document type scale (FR-035, DR-012).
//
// Print Layout and the editor once resolved type from different places: the
// editor read `--editor-fs`/`--editor-lh`/`--font-doc-default`, while the paged
// pipeline rendered through the export stylesheet — which declares document type
// only on a `main` selector the pipeline never emitted, and no `font-size` at
// all. Paged output therefore inherited the APP CHROME scale (14px, `--font-ui`,
// 1.5) and the FR-121 typography setting did nothing to it. Same document, two
// sizes.
//
// The fix is not "set 16px in both places" — that is the same bug with better
// odds. Both surfaces bind to the SAME tokens, and the binding lives here.
//
// View-free by contract: no Svelte, no Dexie, no DOM. The export worker and the
// print route both import it (NFR-01).

/**
 * What the emitted CSS degrades to where papr's tokens are not in scope. Every
 * consumer today renders inside the app shell, so this is a guard rather than a
 * live path — but a guard that must degrade to the type papr actually ships,
 * not to some third scale. Kept honest mechanically: `doc-type-scale.test.ts`
 * pins these to `TYPOGRAPHY_DEFAULTS` and to `app.css`.
 */
export const DOC_TYPE_FALLBACK = {
	fontSize: '16px',
	lineHeight: '1.75',
	fontFamily: "'Comfortaa', system-ui, sans-serif"
} as const;

/**
 * The heading ladder, in `em` off the resolved body size so it scales with the
 * reader's setting instead of pinning a second, independent scale. Mirrors the
 * `.papr-prose` rules in `RichTextEditor.svelte`, and the test asserts they
 * still agree.
 */
export const DOC_HEADING_SCALE = { h1: '1.5em', h2: '1.25em', h3: '1em' } as const;

/** Tight leading for headings — the `--lh-tight` token, with its own fallback. */
export const DOC_HEADING_LINE_HEIGHT = '1.2';

/**
 * Space between blocks, mirroring `.papr-prose > * + *`.
 *
 * This is not cosmetic tidying. papr's app shell loads Tailwind, whose preflight
 * zeroes margins and strips list markers from every element — including the
 * paged output, which renders inside that shell. The editor restores both on
 * `.papr-prose`; the paged pipeline restored neither, so exported PDFs came out
 * with paragraphs run together and bulleted lists with no bullets. Same class of
 * bug as the type scale: the paged surface silently inheriting app-level CSS
 * that was never meant for it.
 */
export const DOC_BLOCK_GAP = '0.75em';
export const DOC_LIST_INDENT = '1.4em';

/**
 * CSS binding `selectors`' document type to the same tokens the editor reads.
 * Both consumers — the in-app exact preview and the `/print` export route —
 * render inside the app shell, so the tokens resolve live and the paged
 * rendering tracks the writer's typography setting; outside it, the literals
 * above apply.
 */
export function docTypeScaleCss(selectors: string[]): string {
	const on = selectors.join(', ');
	const heading = selectors.flatMap((s) => [`${s} h1`, `${s} h2`, `${s} h3`, `${s} h4`]).join(', ');
	return [
		`${on} {`,
		`\tfont-size: var(--editor-fs, ${DOC_TYPE_FALLBACK.fontSize});`,
		`\tline-height: var(--editor-lh, ${DOC_TYPE_FALLBACK.lineHeight});`,
		`\tfont-family: var(--font-doc-default, ${DOC_TYPE_FALLBACK.fontFamily});`,
		`}`,
		`${heading} { line-height: var(--lh-tight, ${DOC_HEADING_LINE_HEIGHT}); font-weight: 700; }`,
		...selectors.flatMap((s) => [
			`${s} h1 { font-size: ${DOC_HEADING_SCALE.h1}; }`,
			`${s} h2 { font-size: ${DOC_HEADING_SCALE.h2}; }`,
			`${s} h3 { font-size: ${DOC_HEADING_SCALE.h3}; }`,
			// Restores what Tailwind's preflight strips. `> * + *` rather than a
			// margin on every block, so the first block on each paged.js page sits
			// flush against the top margin instead of being pushed off it.
			`${s} > * + * { margin-top: ${DOC_BLOCK_GAP}; }`,
			`${s} ul { list-style: disc; padding-left: ${DOC_LIST_INDENT}; }`,
			`${s} ol { list-style: decimal; padding-left: ${DOC_LIST_INDENT}; }`,
			// Re-asserted after the rules above, and higher-specificity, so a task
			// list keeps its checkboxes instead of gaining discs (DOC_CSS says the
			// same thing, but earlier in the cascade).
			`${s} ul[data-type='taskList'] { list-style: none; padding-left: 0.2em; }`
		])
	].join('\n');
}

/**
 * The surface selectors the paged pipeline styles. Both are needed, and neither
 * is redundant:
 *  - `main.papr-doc` is the wrapper the pipeline emits. It must out-specify the
 *    export stylesheet's bare `main` rule, which would otherwise re-impose the
 *    export face on the preview.
 *  - `.pagedjs_page_content` is paged.js's own per-page container, and is the
 *    one element guaranteed to exist in paged output whatever paged.js does
 *    with the wrapper while chunking.
 */
export const PAGED_DOC_SELECTORS = ['main.papr-doc', '.pagedjs_page_content'];

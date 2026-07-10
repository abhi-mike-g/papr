// KaTeX rendering behind a lazy boundary (NFR-01). The CSS import rides the
// same chunk, so KaTeX's fonts are bundled/self-hosted by Vite — nothing is
// fetched from a CDN at runtime (the FR-050 font principle).
export type KatexResult = { html: string } | { error: string };

export async function renderLatex(latex: string): Promise<KatexResult> {
	const [{ default: katex }] = await Promise.all([
		import('katex'),
		import('katex/dist/katex.min.css')
	]);
	try {
		return {
			html: katex.renderToString(latex, {
				displayMode: true,
				throwOnError: true,
				output: 'htmlAndMathml'
			})
		};
	} catch (error) {
		const message = error instanceof Error ? error.message : 'Invalid LaTeX';
		// KaTeX prefixes "KaTeX parse error: " — trim it for a readable state.
		return { error: message.replace(/^KaTeX parse error:\s*/, '') };
	}
}

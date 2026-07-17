// Default entry-file templates per engine (SCR-05). The LaTeX one carries the
// spike-verified pdfTeX trap fix: wasm has no mktexpk, so without lmodern +
// T1 fontenc pdfTeX's bitmap-font fallback fails ("Font tcrm1000 not found");
// XeTeX is unaffected but the template must be safe under both.
import type { EngineId } from './engine';

const TYPST_TEMPLATE = `#set page(margin: 2cm)
#set text(size: 11pt)

= Untitled

Start writing. Math works inline ($x^2$) and in display:

$ sum_(i=0)^n i = (n(n+1)) / 2 $
`;

const LATEX_TEMPLATE = `\\documentclass{article}
% lmodern + T1: required under pdfTeX in the browser (no mktexpk in wasm);
% harmless under XeTeX.
\\usepackage{lmodern}
\\usepackage[T1]{fontenc}
\\usepackage{amsmath}

\\begin{document}

\\section{Untitled}

Start writing. Math works inline ($x^2$) and in display:
\\[ \\sum_{i=0}^{n} i = \\frac{n(n+1)}{2} \\]

\\end{document}
`;

export function entryTemplate(engine: EngineId): string {
	return engine === 'typst' ? TYPST_TEMPLATE : LATEX_TEMPLATE;
}

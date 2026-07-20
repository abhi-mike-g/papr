// FR-057 corpus: representative documents whose compiles define the long-tail
// store's contents — every file the engine requests beyond texlive-basic while
// compiling these becomes a store candidate (recorder.ts). Curated, not
// exhaustive: article/report classes, math (amsmath/amssymb), graphics
// (graphicx/xcolor), layout (geometry), links (hyperref), tables (booktabs),
// code (listings), citations (natbib). Every document carries the
// lmodern+[T1]{fontenc} preamble (pdfTeX wasm has no mktexpk — spike trap).

export interface CorpusDoc {
	/** Unique slug, used as the compile's main file name (`<name>.tex`). */
	name: string;
	/** Packages this document is responsible for exercising. */
	packages: string[];
	source: string;
}

const SAFE_PREAMBLE = ['\\usepackage{lmodern}', '\\usepackage[T1]{fontenc}'].join('\n');

export const CORPUS: CorpusDoc[] = [
	{
		name: 'math-article',
		packages: ['amsmath', 'amssymb'],
		source: `\\documentclass{article}
${SAFE_PREAMBLE}
\\usepackage{amsmath}
\\usepackage{amssymb}
\\begin{document}
\\section{Math}
Inline $\\mathbb{R}$ and aligned display:
\\begin{align}
	\\nabla \\cdot \\mathbf{E} &= \\frac{\\rho}{\\varepsilon_0} \\\\
	\\oint_C \\mathbf{B} \\cdot d\\mathbf{l} &= \\mu_0 I
\\end{align}
\\end{document}
`
	},
	{
		name: 'graphics-report',
		packages: ['graphicx', 'xcolor'],
		source: `\\documentclass{report}
${SAFE_PREAMBLE}
\\usepackage{graphicx}
\\usepackage{xcolor}
\\begin{document}
\\chapter{Graphics}
\\textcolor{blue}{Colored text} and a scaled box:
\\scalebox{1.5}{scaled} \\rotatebox{45}{rotated}
\\end{document}
`
	},
	{
		name: 'layout-links',
		packages: ['geometry', 'hyperref'],
		source: `\\documentclass{article}
${SAFE_PREAMBLE}
\\usepackage[margin=2.5cm]{geometry}
\\usepackage{hyperref}
\\begin{document}
\\section{Links}\\label{sec:links}
See \\autoref{sec:links} and \\url{https://example.org}.
\\end{document}
`
	},
	{
		name: 'tables',
		packages: ['booktabs'],
		source: `\\documentclass{article}
${SAFE_PREAMBLE}
\\usepackage{booktabs}
\\begin{document}
\\begin{tabular}{lr}
	\\toprule Item & Qty \\\\ \\midrule
	Paper & 3 \\\\ Ink & 1 \\\\ \\bottomrule
\\end{tabular}
\\end{document}
`
	},
	{
		name: 'code-listings',
		packages: ['listings'],
		source: `\\documentclass{article}
${SAFE_PREAMBLE}
\\usepackage{listings}
\\begin{document}
\\begin{lstlisting}[language=Python]
def greet(name):
    return f"hello {name}"
\\end{lstlisting}
\\end{document}
`
	},
	{
		name: 'citations-natbib',
		packages: ['natbib'],
		source: `\\documentclass{article}
${SAFE_PREAMBLE}
\\usepackage{natbib}
\\begin{document}
As shown by \\citet{knuth84} and others \\citep{lamport94}.
\\begin{thebibliography}{9}
	\\bibitem[Knuth(1984)]{knuth84} D. Knuth. \\emph{The TeXbook}. 1984.
	\\bibitem[Lamport(1994)]{lamport94} L. Lamport. \\emph{LaTeX}. 1994.
\\end{thebibliography}
\\end{document}
`
	}
];

/** Every package FR-057 names must be exercised by some corpus document. */
export const REQUIRED_PACKAGES = [
	'amsmath',
	'amssymb',
	'graphicx',
	'hyperref',
	'geometry',
	'xcolor',
	'booktabs',
	'listings',
	'natbib'
];

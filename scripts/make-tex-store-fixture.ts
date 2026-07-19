// Writes the dev/e2e LaTeX package-store fixture (FR-056, DR-011) into
// gitignored static/tex-store/ — a handcrafted, spike-style stand-in for the
// published long-tail store that scripts/build-tex-core.ts (Phase 6b2) will
// produce. Files are addressable as {kpseFormat}/{filename}; format 26 is
// kpathsea's `tex` format (.sty/.cls/.tex inputs).
//
// Contents (all deliberately absent from the engine's texlive-basic core, so
// every use exercises the kpathsea-miss → /papr-tex/ → store path):
//   paprnote.sty  — the e2e happy-path package
//   paprbox.sty   — a leaf dependency
//   paprchain.sty — \RequirePackage{paprbox}: proves transitive misses
//                   resolve automatically (each miss re-enters the resolver)
// `paprmissing.sty` is deliberately NOT here — the named-diagnostic case.
// Deterministic and offline; safe to re-run any time.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const KPSE_TEX_FORMAT = 26;

const PACKAGES: Record<string, string> = {
	'paprnote.sty': `\\NeedsTeXFormat{LaTeX2e}
\\ProvidesPackage{paprnote}[2026/07/19 papr store-fixture note macro]
\\newcommand{\\paprnote}[1]{\\textbf{Note:} \\emph{#1}}
\\endinput
`,
	'paprbox.sty': `\\NeedsTeXFormat{LaTeX2e}
\\ProvidesPackage{paprbox}[2026/07/19 papr store-fixture box macro]
\\newcommand{\\paprbox}[1]{[#1]}
\\endinput
`,
	'paprchain.sty': `\\NeedsTeXFormat{LaTeX2e}
\\ProvidesPackage{paprchain}[2026/07/19 papr store-fixture transitive dep]
\\RequirePackage{paprbox}
\\newcommand{\\paprchain}[1]{\\paprbox{#1}}
\\endinput
`
};

const dest = join(import.meta.dir, '..', 'static', 'tex-store', String(KPSE_TEX_FORMAT));
mkdirSync(dest, { recursive: true });
for (const [name, contents] of Object.entries(PACKAGES)) {
	writeFileSync(join(dest, name), contents);
}
console.log(`make-tex-store-fixture: wrote ${Object.keys(PACKAGES).length} packages → ${dest}`);

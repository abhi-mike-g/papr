// Pure parsers between busytex's text output and papr's typed statuses /
// diagnostics (FR-055). Used by latex-worker (live print stream) and
// latex-engine (final log → TypesetDiagnostic[]); no DOM, no worker APIs —
// unit-testable directly.
import type { TypesetDiagnostic } from '../engine';

/** A live signal parsed from one BusytexPipeline print line. */
export type PrintSignal =
	| { kind: 'download-progress'; loaded: number; total: number }
	| { kind: 'tex-pass' }
	| { kind: 'assemble' };

/**
 * The pipeline routes emscripten's setStatus through its print callback: the
 * file-packager reports `Downloading data... (loaded/total)` while pulling
 * the ~91 MB texlive-basic pack (the one-time download, FR-055/057), and
 * `_run_cmd` prints `$ busytex <cmd>` before every applet run — one line per
 * TeX pass ("Compiling… pass n") plus the xdvipdfmx PDF-assembly step.
 */
export function parsePrintLine(line: string): PrintSignal | null {
	const download = /Downloading data\.\.\. \((\d+)\/(\d+)\)/.exec(line);
	if (download) {
		return {
			kind: 'download-progress',
			loaded: Number(download[1]),
			total: Number(download[2])
		};
	}
	if (/^\$ busytex (xelatex|pdflatex|lualatex|luahblatex)\b/.test(line))
		return { kind: 'tex-pass' };
	if (/^\$ busytex xdvipdfmx\b/.test(line)) return { kind: 'assemble' };
	return null;
}

const MISSING_FILE = /File [`']([^`']+)' not found/;

/**
 * Files TeX reported as not found (`! LaTeX Error: File \`x.sty' not
 * found.`). The engine cross-references these with the resolver's
 * offline-miss events to produce the package-named offline diagnostic
 * (FR-056/058) — a plain miss stays a plain readable error.
 */
export function extractMissingFiles(log: string): string[] {
	const names = new Set<string>();
	for (const line of log.split('\n')) {
		const match = MISSING_FILE.exec(line);
		if (match) names.add(match[1]);
	}
	return [...names];
}

const MAX_DIAGNOSTICS = 20;

/**
 * TeX log → readable diagnostics. TeX errors are `! message` lines with an
 * `l.<line>` locator within the next few lines; `LaTeX Warning:` lines come
 * through as warnings. Never throws; an empty result for a failed compile is
 * the caller's cue to fall back to a generic message.
 */
export function parseTexDiagnostics(log: string): TypesetDiagnostic[] {
	const diagnostics: TypesetDiagnostic[] = [];
	const lines = log.split('\n');
	for (let i = 0; i < lines.length && diagnostics.length < MAX_DIAGNOSTICS; i++) {
		const line = lines[i];
		if (line.startsWith('! ')) {
			let range: string | undefined;
			for (let j = i + 1; j < Math.min(i + 8, lines.length); j++) {
				const locator = /^l\.(\d+)/.exec(lines[j]);
				if (locator) {
					range = locator[1];
					break;
				}
			}
			diagnostics.push({ severity: 'error', message: line.slice(2).trim(), range });
		} else {
			const warning = /^LaTeX Warning: (.+)$/.exec(line);
			if (warning) diagnostics.push({ severity: 'warning', message: warning[1].trim() });
		}
	}
	return diagnostics;
}

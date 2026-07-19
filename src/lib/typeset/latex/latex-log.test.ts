// FR-055 log/print parsing: live pass + download signals, and TeX log →
// readable diagnostics incl. missing-file extraction (feeds FR-056/058).
import { describe, expect, it } from 'vitest';
import { extractMissingFiles, parsePrintLine, parseTexDiagnostics } from './latex-log';

describe('parsePrintLine', () => {
	it('reads file-packager download progress (the one-time core download)', () => {
		expect(parsePrintLine('Downloading data... (45088768/90782222)')).toEqual({
			kind: 'download-progress',
			loaded: 45088768,
			total: 90782222
		});
	});

	it('counts TeX passes from $ busytex command lines', () => {
		expect(parsePrintLine('$ busytex xelatex -synctex=1 main.tex')).toEqual({ kind: 'tex-pass' });
		expect(parsePrintLine('$ busytex pdflatex --fmt pdflatex.fmt main.tex')).toEqual({
			kind: 'tex-pass'
		});
		expect(parsePrintLine('$ busytex xdvipdfmx -o main.pdf main.xdv')).toEqual({
			kind: 'assemble'
		});
	});

	it('ignores unrelated prints', () => {
		expect(parsePrintLine('$ busytex bibtex8 --8bit main.aux')).toBeNull();
		expect(parsePrintLine('TeX packages: [lmodern, amsmath]')).toBeNull();
		expect(parsePrintLine('$ echo $?')).toBeNull();
	});
});

describe('parseTexDiagnostics', () => {
	it('captures a TeX error with its line locator', () => {
		const log = [
			'This is XeTeX, Version 3.141592653',
			'! Undefined control sequence.',
			'<recently read> \\badmacro',
			'l.7 \\badmacro',
			''
		].join('\n');
		expect(parseTexDiagnostics(log)).toEqual([
			{ severity: 'error', message: 'Undefined control sequence.', range: '7' }
		]);
	});

	it('captures the file-not-found error and extracts the file name', () => {
		const log = [
			"! LaTeX Error: File `paprmissing.sty' not found.",
			'',
			'Type X to quit or <RETURN> to proceed,'
		].join('\n');
		const diagnostics = parseTexDiagnostics(log);
		expect(diagnostics[0].severity).toBe('error');
		expect(diagnostics[0].message).toContain("File `paprmissing.sty' not found");
		expect(extractMissingFiles(log)).toEqual(['paprmissing.sty']);
	});

	it('reports LaTeX warnings as warnings', () => {
		const log = 'LaTeX Warning: Label(s) may have changed. Rerun to get cross-references right.';
		expect(parseTexDiagnostics(log)).toEqual([
			{
				severity: 'warning',
				message: 'Label(s) may have changed. Rerun to get cross-references right.'
			}
		]);
	});

	it('is quiet on a clean log', () => {
		expect(parseTexDiagnostics('This is XeTeX\nOutput written on main.pdf (1 page).')).toEqual([]);
		expect(extractMissingFiles('all good')).toEqual([]);
	});
});

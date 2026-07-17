// The engine seam's per-engine conventions (FR-054: chips swap conventions).
import { describe, expect, it } from 'vitest';
import { ENGINE_META } from './engine';

describe('engine metadata (DR-005/FR-054)', () => {
	it('typst convention: .typ files, main.typ entry, typst syntax', () => {
		expect(ENGINE_META.typst).toEqual({
			label: 'Typst',
			extension: '.typ',
			entryFile: 'main.typ',
			language: 'typst'
		});
	});

	it('latex convention: .tex files, main.tex entry, latex syntax', () => {
		expect(ENGINE_META.latex).toEqual({
			label: 'LaTeX',
			extension: '.tex',
			entryFile: 'main.tex',
			language: 'latex'
		});
	});
});

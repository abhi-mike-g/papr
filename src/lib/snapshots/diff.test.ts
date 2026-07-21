// Diff extraction + pure line diff (FR-081).
import { describe, expect, it } from 'vitest';
import { contentToLines, diffLines, snapshotExcerpt } from './diff';
import type { PmDocJson } from '$lib/shared/types';

const doc = (...content: unknown[]): PmDocJson => ({ type: 'doc', content });
const p = (text: string) =>
	text === '' ? { type: 'paragraph' } : { type: 'paragraph', content: [{ type: 'text', text }] };

describe('contentToLines', () => {
	it('splits typeset (string) sources on newlines', () => {
		expect(contentToLines('a\nb\n')).toEqual(['a', 'b', '']);
	});

	it('extracts one line per textblock from PM JSON', () => {
		const pm = doc(
			{ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Title' }] },
			p('first'),
			p(''),
			p('second')
		);
		expect(contentToLines(pm)).toEqual(['Title', 'first', '', 'second']);
	});

	it('recurses into nested blocks (lists, blockquotes)', () => {
		const pm = doc({
			type: 'bulletList',
			content: [
				{ type: 'listItem', content: [p('one')] },
				{ type: 'listItem', content: [p('two')] }
			]
		});
		expect(contentToLines(pm)).toEqual(['one', 'two']);
	});

	it('splits code blocks and hard breaks into lines', () => {
		const pm = doc(
			{ type: 'codeBlock', content: [{ type: 'text', text: 'let a;\nlet b;' }] },
			{
				type: 'paragraph',
				content: [{ type: 'text', text: 'x' }, { type: 'hardBreak' }, { type: 'text', text: 'y' }]
			}
		);
		expect(contentToLines(pm)).toEqual(['let a;', 'let b;', 'x', 'y']);
	});

	it('represents content-less atoms as stable placeholders', () => {
		const pm = doc(p('a'), { type: 'horizontalRule' }, p('b'));
		expect(contentToLines(pm)).toEqual(['a', '[horizontalRule]', 'b']);
	});

	it('extracts real lines from attrs-based code and math atoms', () => {
		const pm = doc(
			{ type: 'codeBlock', attrs: { language: 'js', code: 'let a;\nlet b;' } },
			{ type: 'mathBlock', attrs: { latex: 'x^2' } }
		);
		expect(contentToLines(pm)).toEqual(['let a;', 'let b;', 'x^2']);
	});
});

describe('diffLines', () => {
	it('marks identical inputs as all-same', () => {
		const rows = diffLines(['a', 'b'], ['a', 'b']);
		expect(rows).toEqual([
			{ left: 'a', right: 'a', kind: 'same' },
			{ left: 'b', right: 'b', kind: 'same' }
		]);
	});

	it('shows a pure addition on the right only', () => {
		const rows = diffLines(['a', 'c'], ['a', 'b', 'c']);
		expect(rows).toEqual([
			{ left: 'a', right: 'a', kind: 'same' },
			{ left: null, right: 'b', kind: 'changed' },
			{ left: 'c', right: 'c', kind: 'same' }
		]);
	});

	it('shows a pure removal on the left only', () => {
		const rows = diffLines(['a', 'b', 'c'], ['a', 'c']);
		expect(rows).toEqual([
			{ left: 'a', right: 'a', kind: 'same' },
			{ left: 'b', right: null, kind: 'changed' },
			{ left: 'c', right: 'c', kind: 'same' }
		]);
	});

	it('pairs a changed line side-by-side in one row', () => {
		const rows = diffLines(['a', 'old', 'c'], ['a', 'new', 'c']);
		expect(rows).toEqual([
			{ left: 'a', right: 'a', kind: 'same' },
			{ left: 'old', right: 'new', kind: 'changed' },
			{ left: 'c', right: 'c', kind: 'same' }
		]);
	});

	it('handles empty sides', () => {
		expect(diffLines([], ['a'])).toEqual([{ left: null, right: 'a', kind: 'changed' }]);
		expect(diffLines(['a'], [])).toEqual([{ left: 'a', right: null, kind: 'changed' }]);
		expect(diffLines([], [])).toEqual([]);
	});
});

describe('snapshotExcerpt', () => {
	it('uses the first non-empty line, shortened', () => {
		expect(snapshotExcerpt(doc(p(''), p('hello world')))).toBe('hello world');
		expect(snapshotExcerpt('x'.repeat(100))).toBe(`${'x'.repeat(80)}…`);
		expect(snapshotExcerpt(doc(p('')))).toBe('(empty)');
	});
});

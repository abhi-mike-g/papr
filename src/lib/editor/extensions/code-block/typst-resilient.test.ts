// The resilient Typst language guard (see typst-resilient.ts): doc changes
// must never enter the wasm incremental-reparse path, and a trapping wasm
// parser must degrade highlighting instead of wedging the editor.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EditorState } from '@codemirror/state';
import type { Input, PartialParse, Tree } from '@lezer/common';

const spies = vi.hoisted(() => ({
	clearParser: vi.fn(),
	createParse: vi.fn(),
	advance: vi.fn()
}));

vi.mock('codemirror-lang-typst', async () => {
	const { HighlightStyle } = await import('@codemirror/language');
	const { tags } = await import('@lezer/highlight');
	const { Parser } = await import('@lezer/common');
	class MockTypstParser extends Parser {
		createParse(input: Input): PartialParse {
			spies.createParse(input);
			return {
				parsedPos: 0,
				stoppedAt: null,
				stopAt: () => {},
				advance: (): Tree | null => spies.advance() as Tree | null
			};
		}
		clearParser(): void {
			spies.clearParser();
		}
	}
	return {
		TypstParser: MockTypstParser,
		typstHighlight: [],
		TypstHighlightSytle: HighlightStyle.define([{ tag: tags.heading, fontWeight: 'bold' }])
	};
});

import { resilientTypst } from './typst-resilient';

function stubInput(text: string): Input {
	return {
		length: text.length,
		chunk: (from: number) => text.slice(from),
		lineChunks: false,
		read: (from: number, to: number) => text.slice(from, to)
	} as Input;
}

beforeEach(() => {
	vi.clearAllMocks();
});

describe('resilientTypst guard', () => {
	it('drops the wasm parser on every doc change — no incremental reparse', () => {
		const support = resilientTypst();
		const state = EditorState.create({ doc: '= Hi\n', extensions: [support] });
		spies.clearParser.mockClear();
		const tr = state.update({ changes: { from: 0, to: 0, insert: 'x' } });
		expect(tr.state.doc.toString()).toBe('x= Hi\n');
		expect(spies.clearParser).toHaveBeenCalled();
	});

	it('a transaction with no doc change leaves the parser alone', () => {
		const support = resilientTypst();
		const state = EditorState.create({ doc: '= Hi\n', extensions: [support] });
		spies.clearParser.mockClear();
		state.update({ selection: { anchor: 2 } });
		expect(spies.clearParser).not.toHaveBeenCalled();
	});

	it('a trapping advance degrades to a full-length tree and resets the parser', () => {
		const support = resilientTypst();
		const input = stubInput('= Hi\n');
		spies.advance.mockImplementation(() => {
			throw new Error('recursive use of an object detected');
		});
		const parse = support.language.parser.createParse(input, [], [{ from: 0, to: input.length }]);
		const tree = parse.advance();
		expect(tree).not.toBeNull();
		expect(tree?.length).toBe(input.length);
		expect(spies.clearParser).toHaveBeenCalled();
	});

	it('opens the circuit after repeated traps — createParse is no longer entered', () => {
		const support = resilientTypst();
		const input = stubInput('= Hi\n');
		spies.advance.mockImplementation(() => {
			throw new Error('poisoned');
		});
		for (let i = 0; i < 3; i++) {
			support.language.parser.createParse(input, [], [{ from: 0, to: input.length }]).advance();
		}
		spies.createParse.mockClear();
		const parse = support.language.parser.createParse(input, [], [{ from: 0, to: input.length }]);
		expect(spies.createParse).not.toHaveBeenCalled();
		expect(parse.advance()?.length).toBe(input.length);
	});

	it('a healthy advance result resets the failure count', () => {
		const support = resilientTypst();
		const input = stubInput('= Hi\n');
		const parser = support.language.parser;
		spies.advance.mockImplementation(() => {
			throw new Error('trap');
		});
		parser.createParse(input, [], [{ from: 0, to: input.length }]).advance();
		parser.createParse(input, [], [{ from: 0, to: input.length }]).advance();
		// Recovery: the wasm object came back after the reset.
		spies.advance.mockImplementation(() => null);
		parser.createParse(input, [], [{ from: 0, to: input.length }]).advance();
		spies.createParse.mockClear();
		parser.createParse(input, [], [{ from: 0, to: input.length }]);
		expect(spies.createParse).toHaveBeenCalledTimes(1);
	});
});

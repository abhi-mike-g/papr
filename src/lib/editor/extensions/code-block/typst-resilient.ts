// codemirror-lang-typst syncs a wasm-held copy of the document by feeding
// every editor change into typst-syntax's incremental reparse. Under rapid
// successive edits that reparse can panic (typst-syntax lib.rs:123 unwrap on
// None, codemirror-lang-typst 0.4.0 = latest), and a panicked wasm object is
// permanently poisoned ("recursive use of an object…") — the throw aborts
// CodeMirror's transaction dispatch, wedging the editor with its DOM diverged
// from state and starving updateListeners (no saves, no recompiles).
//
// This wrapper reuses the package's parser + highlight tags but never enters
// the incremental path: any doc change drops the wasm parser, and the next
// highlight pass re-parses the full document (a full typst-syntax parse in
// wasm is fast; typeset sources are small). If the wasm still traps, parsing
// degrades to an unhighlighted tree — the editor itself must never break.
// Lazy-loaded via the language registry only (NFR-01).
import { StateField } from '@codemirror/state';
import type { Input, NodePropSource, PartialParse, TreeFragment } from '@lezer/common';
import { NodeType, Tree } from '@lezer/common';
import {
	Language,
	LanguageSupport,
	defineLanguageFacet,
	language,
	syntaxHighlighting
} from '@codemirror/language';
import { TypstHighlightSytle, TypstParser, typstHighlight } from 'codemirror-lang-typst';

const facetData = defineLanguageFacet({ commentTokens: { block: { open: '/*', close: '*/' } } });

/** Consecutive wasm traps before highlighting gives up for the session. */
const MAX_WASM_FAILURES = 3;

/** Full-length tree with no nodes: parse "done", nothing highlighted. */
function unhighlightedTree(length: number): Tree {
	return new Tree(NodeType.none, [], [], length);
}

function finishedParse(input: Input): PartialParse {
	const tree = unhighlightedTree(input.length);
	return {
		parsedPos: input.length,
		stoppedAt: null,
		advance: () => tree,
		stopAt: () => {}
	};
}

export function resilientTypst(): LanguageSupport {
	// The published d.ts omits the constructor parameter the implementation
	// requires (the highlight NodePropSource).
	const ParserCtor = TypstParser as unknown as new (highlighting: NodePropSource) => TypstParser;
	const parser = new ParserCtor(typstHighlight);
	let wasmFailures = 0;

	const createParse = parser.createParse.bind(parser);
	parser.createParse = (
		input: Input,
		fragments: readonly TreeFragment[],
		ranges: readonly { from: number; to: number }[]
	): PartialParse => {
		if (wasmFailures >= MAX_WASM_FAILURES) return finishedParse(input);
		try {
			const parse = createParse(input, fragments, ranges);
			const advance = parse.advance.bind(parse);
			parse.advance = (): Tree | null => {
				try {
					const tree = advance();
					wasmFailures = 0;
					// null would make CodeMirror poll advance() forever.
					return tree ?? unhighlightedTree(input.length);
				} catch {
					wasmFailures += 1;
					parser.clearParser();
					return unhighlightedTree(input.length);
				}
			};
			return parse;
		} catch {
			wasmFailures += 1;
			parser.clearParser();
			return finishedParse(input);
		}
	};

	// Replaces the package's own update listener, which is what fed edits into
	// the panic-prone reparse inside transaction dispatch.
	const dropParserOnEdit = StateField.define<null>({
		create: () => null,
		update(_value, tr) {
			if (tr.docChanged || tr.startState.facet(language) !== tr.state.facet(language)) {
				try {
					parser.clearParser();
				} catch {
					// Poisoned instance — the createParse guard recovers or degrades.
				}
			}
			return null;
		}
	});

	return new LanguageSupport(
		new Language(
			facetData,
			parser,
			[dropParserOnEdit, syntaxHighlighting(TypstHighlightSytle)],
			'typst'
		)
	);
}

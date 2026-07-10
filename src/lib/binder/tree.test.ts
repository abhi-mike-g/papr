// FR-024: pure tree operations — building the binder tree from flat rows,
// flattening visible rows for keyboard navigation, locating nodes, and the
// nest-into-own-subtree guard.
import { describe, expect, it } from 'vitest';
import { buildTree, findNode, flattenVisible, isDescendant } from './tree';
import type { DocumentId, DocumentRecord } from '$lib/shared/types';

let counter = 0;
function doc(
	id: string,
	parentId: string | null,
	order: number,
	title = `doc-${counter++}`
): DocumentRecord {
	return {
		id: id as DocumentId,
		projectId: 'p1' as DocumentRecord['projectId'],
		parentId: parentId as DocumentId | null,
		order,
		title,
		type: 'chapter',
		content: '',
		synopsis: '',
		label: null,
		status: 'todo'
	};
}

const flat = [
	doc('a', null, 0),
	doc('b', null, 1),
	doc('a1', 'a', 0),
	doc('a2', 'a', 1),
	doc('a1x', 'a1', 0)
];

describe('buildTree (FR-024)', () => {
	it('nests by parentId and sorts siblings by order', () => {
		const tree = buildTree(flat);
		expect(tree.map((n) => n.id)).toEqual(['a', 'b']);
		expect(tree[0].children.map((n) => n.id)).toEqual(['a1', 'a2']);
		expect(tree[0].children[0].children.map((n) => n.id)).toEqual(['a1x']);
	});

	it('sorts out-of-order siblings by their order field', () => {
		const tree = buildTree([doc('x', null, 2), doc('y', null, 0), doc('z', null, 1)]);
		expect(tree.map((n) => n.id)).toEqual(['y', 'z', 'x']);
	});

	it('surfaces orphans (missing parent) at the root instead of dropping them', () => {
		const tree = buildTree([doc('a', null, 0), doc('lost', 'gone', 0)]);
		expect(tree.map((n) => n.id)).toEqual(['a', 'lost']);
	});
});

describe('flattenVisible', () => {
	it('lists only rows whose ancestors are all expanded, with depth', () => {
		const tree = buildTree(flat);
		const all = new Set(['a', 'a1'] as DocumentId[]);
		const rows = flattenVisible(tree, all);
		expect(rows.map((r) => [r.node.id, r.depth])).toEqual([
			['a', 0],
			['a1', 1],
			['a1x', 2],
			['a2', 1],
			['b', 0]
		]);
		// Collapse 'a1' → its subtree disappears.
		const partial = flattenVisible(tree, new Set(['a'] as DocumentId[]));
		expect(partial.map((r) => r.node.id)).toEqual(['a', 'a1', 'a2', 'b']);
	});
});

describe('findNode', () => {
	it('returns node, parent, sibling index and sibling list', () => {
		const tree = buildTree(flat);
		const hit = findNode(tree, 'a2' as DocumentId);
		expect(hit?.node.id).toBe('a2');
		expect(hit?.parent?.id).toBe('a');
		expect(hit?.index).toBe(1);
		expect(hit?.siblings.map((n) => n.id)).toEqual(['a1', 'a2']);
		expect(findNode(tree, 'nope' as DocumentId)).toBeNull();
	});
});

describe('isDescendant (nest guard)', () => {
	it('detects transitive descendants and rejects non-descendants', () => {
		expect(isDescendant(flat, 'a' as DocumentId, 'a1x' as DocumentId)).toBe(true);
		expect(isDescendant(flat, 'a1' as DocumentId, 'a1x' as DocumentId)).toBe(true);
		expect(isDescendant(flat, 'b' as DocumentId, 'a1x' as DocumentId)).toBe(false);
		expect(isDescendant(flat, 'a1x' as DocumentId, 'a' as DocumentId)).toBe(false);
	});
});

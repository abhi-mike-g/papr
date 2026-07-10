// Pure binder-tree operations (FR-024): build the tree from flat `documents`
// rows (parentId + order), flatten the visible rows for keyboard navigation,
// and locate nodes for move/nest computations. Persistence lives in
// `document-repo.moveDocument`; this file has no storage access.
import type { DocumentId, DocumentRecord } from '$lib/shared/types';

export interface BinderNode {
	/** = doc.id — svelte-dnd-action requires a top-level `id`. */
	id: DocumentId;
	doc: DocumentRecord;
	children: BinderNode[];
}

export function buildTree(docs: DocumentRecord[]): BinderNode[] {
	const byId = new Map<DocumentId, BinderNode>(
		docs.map((doc) => [doc.id, { id: doc.id, doc, children: [] }])
	);
	const roots: BinderNode[] = [];
	for (const node of byId.values()) {
		const parent = node.doc.parentId ? byId.get(node.doc.parentId) : undefined;
		// Orphans (missing parent) surface at the root rather than vanishing.
		if (parent && parent !== node) parent.children.push(node);
		else roots.push(node);
	}
	const sortLevel = (nodes: BinderNode[]) => {
		nodes.sort((a, b) => a.doc.order - b.doc.order);
		for (const node of nodes) sortLevel(node.children);
	};
	sortLevel(roots);
	return roots;
}

export interface VisibleRow {
	node: BinderNode;
	depth: number;
	parentId: DocumentId | null;
}

/** Depth-first list of rows currently visible given the expanded set. */
export function flattenVisible(
	nodes: BinderNode[],
	expanded: ReadonlySet<DocumentId>,
	depth = 0,
	parentId: DocumentId | null = null
): VisibleRow[] {
	const rows: VisibleRow[] = [];
	for (const node of nodes) {
		rows.push({ node, depth, parentId });
		if (expanded.has(node.id)) {
			rows.push(...flattenVisible(node.children, expanded, depth + 1, node.id));
		}
	}
	return rows;
}

export interface NodeLocation {
	node: BinderNode;
	/** null when the node is at the root. */
	parent: BinderNode | null;
	/** Index among its siblings. */
	index: number;
	siblings: BinderNode[];
}

export function findNode(nodes: BinderNode[], id: DocumentId): NodeLocation | null {
	const walk = (level: BinderNode[], parent: BinderNode | null): NodeLocation | null => {
		for (let index = 0; index < level.length; index++) {
			const node = level[index];
			if (node.id === id) return { node, parent, index, siblings: level };
			const hit = walk(node.children, node);
			if (hit) return hit;
		}
		return null;
	};
	return walk(nodes, null);
}

/** True when `id` sits inside `ancestorId`'s subtree (guards nest-into-self). */
export function isDescendant(
	docs: DocumentRecord[],
	ancestorId: DocumentId,
	id: DocumentId
): boolean {
	const byId = new Map(docs.map((doc) => [doc.id, doc]));
	let current = byId.get(id);
	const seen = new Set<DocumentId>();
	while (current?.parentId && !seen.has(current.id)) {
		if (current.parentId === ancestorId) return true;
		seen.add(current.id);
		current = byId.get(current.parentId);
	}
	return false;
}

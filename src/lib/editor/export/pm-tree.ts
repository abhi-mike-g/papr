// The plain-JSON view of a ProseMirror document, shared by the hand-written
// exporters (DOCX/ODT/RTF) that walk the tree directly rather than going
// through a TipTap renderer. View-free; no schema import, deliberately — these
// exporters read stored content, which may predate any schema change.
export interface JsonNode {
	type?: string;
	text?: string;
	attrs?: Record<string, unknown>;
	marks?: { type: string; attrs?: Record<string, unknown> }[];
	content?: JsonNode[];
}

/** Marks of an inline node, keyed by type — the shape every exporter wants. */
export function markMap(node: JsonNode): Map<string, { attrs?: Record<string, unknown> }> {
	return new Map((node.marks ?? []).map((mark) => [mark.type, mark]));
}

/** A string attribute, or '' — attrs are `unknown` by contract. */
export function attrString(node: JsonNode, name: string): string {
	const value = node.attrs?.[name];
	return typeof value === 'string' ? value : '';
}

/** Top-level blocks of a document (`content` is `unknown[]` on PmDocJson). */
export function topLevel(content: { content?: unknown[] }): JsonNode[] {
	return (content.content as JsonNode[] | undefined) ?? [];
}

/** Concatenated text of a subtree — headings → TOC entries, cells → labels. */
export function plainText(nodes: JsonNode[] | undefined): string {
	let out = '';
	for (const node of nodes ?? []) {
		if (typeof node.text === 'string') out += node.text;
		else out += plainText(node.content);
	}
	return out;
}

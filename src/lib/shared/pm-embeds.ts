// Pure ProseMirror-content walk for excalidrawEmbed node ids. Lives in shared/
// (no deps) so persistence/export, the print route, and the diagram-orphan GC
// can all use it without an import cycle.

/** Every embedId referenced by excalidrawEmbed nodes in a PM document. */
export function collectEmbedIds(content: unknown, into: Set<string> = new Set()): Set<string> {
	if (Array.isArray(content)) {
		for (const child of content) collectEmbedIds(child, into);
		return into;
	}
	if (typeof content !== 'object' || content === null) return into;
	const node = content as { type?: string; attrs?: { embedId?: string }; content?: unknown };
	if (node.type === 'excalidrawEmbed' && typeof node.attrs?.embedId === 'string') {
		into.add(node.attrs.embedId);
	}
	collectEmbedIds(node.content, into);
	return into;
}

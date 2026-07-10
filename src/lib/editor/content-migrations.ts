// On-load content migrations (schema evolution per ARCHITECTURE §5). Phase 4
// changed `codeBlock` from a text-content node (StarterKit) to an atom whose
// raw text lives in `attrs.code` (FR-061) — convert old-format nodes so
// pre-Phase-4 documents keep their code. Pure and idempotent; applied by the
// editor before mounting content.
import type { PmDocJson } from '$lib/shared/types';

interface PmNode {
	type?: string;
	attrs?: Record<string, unknown>;
	content?: unknown[];
	text?: string;
	[key: string]: unknown;
}

function textOf(node: PmNode): string {
	if (typeof node.text === 'string') return node.text;
	return (node.content ?? []).map((child) => textOf(child as PmNode)).join('');
}

function migrateNode(raw: unknown): unknown {
	if (raw === null || typeof raw !== 'object') return raw;
	const node = raw as PmNode;
	if (node.type === 'codeBlock' && Array.isArray(node.content)) {
		const migrated: PmNode = {
			...node,
			attrs: {
				language: (node.attrs?.language as string | null) ?? 'plaintext',
				code: textOf(node)
			}
		};
		delete migrated.content;
		return migrated;
	}
	if (Array.isArray(node.content)) {
		return { ...node, content: node.content.map(migrateNode) };
	}
	return node;
}

export function migrateContent(doc: PmDocJson | null): PmDocJson | null {
	if (!doc?.content) return doc;
	return { ...doc, content: doc.content.map(migrateNode) };
}

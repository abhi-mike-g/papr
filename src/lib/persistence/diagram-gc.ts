// Diagram-orphan GC (ARCHITECTURE.md §15 debt; FR-044). PM-keyboard deletion
// of an excalidrawEmbed leaves its diagrams record behind — a NodeView cannot
// tell "deleted" from "unmounted". This sweep reconciles: a diagram whose
// ownerRef is neither a project id (standalone scene) nor an embed id present
// in ANY document is an orphan. It is collected only once older than a grace
// window, so an immediately-undone delete (ProseMirror re-inserts the same
// embedId) still finds its scene. Runs on project open and before export.
//
// The sweep is GLOBAL, not per-project: embed ids are unique and a diagram
// carries no projectId, so "unreferenced anywhere" is the only safe orphan
// test — a per-project diff would flag another project's diagrams. Reads stay
// inside persistence/ (repository boundary); the cost is one pass over small
// records, acceptable at open/export cadence.
import { db } from './db';
import { collectEmbedIds } from '$lib/shared/pm-embeds';
import { deleteDiagram } from './diagram-repo';

/** Undo-safety window: a scene orphaned more recently than this is spared. */
export const ORPHAN_GRACE_MS = 5 * 60 * 1000;

/** Every ownerRef that is still "live" — a project id or a referenced embed. */
async function liveOwnerRefs(): Promise<Set<string>> {
	const live = new Set<string>();
	for (const project of await db.projects.toArray()) live.add(project.id);
	for (const doc of await db.documents.toArray()) {
		if (doc.content && typeof doc.content === 'object') collectEmbedIds(doc.content, live);
	}
	return live;
}

/**
 * Delete diagram records (and their OPFS blobs) whose owner no longer exists,
 * older than `graceMs`. Returns the number collected. Undo-safe by grace.
 */
export async function collectDiagramOrphans(
	now: number = Date.now(),
	graceMs: number = ORPHAN_GRACE_MS
): Promise<number> {
	const live = await liveOwnerRefs();
	let collected = 0;
	for (const diagram of await db.diagrams.toArray()) {
		if (live.has(diagram.ownerRef)) continue; // still referenced — keep
		// Records predating the GC lack updatedAt → treated as aged (age from 0).
		if (now - (diagram.updatedAt ?? 0) < graceMs) continue; // within grace — keep
		await deleteDiagram(diagram.id);
		collected++;
	}
	return collected;
}

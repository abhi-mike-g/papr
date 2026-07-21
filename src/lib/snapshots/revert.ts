// Revert (FR-082): replace the document's content with a snapshot, taking a
// labeled safety snapshot of the pre-revert state FIRST — if anything fails
// after that point, current work is already preserved. Undo of a revert goes
// through the safety snapshot, never ProseMirror history (DR-008 guardrail:
// snapshots are repo-level).
import { getDocument, saveContent } from '$lib/persistence/document-repo';
import { getSnapshot, takeSnapshot } from '$lib/persistence/snapshot-repo';
import type { SnapshotId } from '$lib/shared/types';

export const PRE_REVERT_LABEL = 'Pre-revert safety';

export async function revertToSnapshot(id: SnapshotId): Promise<void> {
	const snapshot = await getSnapshot(id);
	if (!snapshot) throw new Error(`revert: no snapshot ${id}`);
	const doc = await getDocument(snapshot.documentId);
	if (!doc) throw new Error(`revert: snapshot ${id} has no document`);
	await takeSnapshot(doc.id, doc.content, PRE_REVERT_LABEL);
	// Deep-copy PM JSON so the document never shares a subtree with the snapshot.
	const content =
		typeof snapshot.content === 'string' ? snapshot.content : structuredClone(snapshot.content);
	await saveContent(doc.id, content);
}

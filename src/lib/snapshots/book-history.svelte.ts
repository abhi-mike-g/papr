// Snapshot/history state for the book workspace (FR-080–082) — the
// take/list/compare/revert orchestration lives with the snapshots module (§7);
// the workspace injects how to flush and re-open its editor. Same controller
// pattern as editor/slash-controller.svelte.ts.
import { getDocument } from '$lib/persistence/document-repo';
import { listSnapshots, takeSnapshot } from '$lib/persistence/snapshot-repo';
import type { DocumentId, SnapshotId, SnapshotRecord } from '$lib/shared/types';
import { revertToSnapshot } from './revert';

export interface HistoryHost {
	/** The document snapshots act on (the workspace selection). */
	activeId(): DocumentId | null;
	/** Flush the mounted editor's pending edit, if one is mounted. */
	flush(): Promise<void>;
	/** Show the document fresh after a revert (remount editor on new content). */
	reopen(id: DocumentId): Promise<void>;
}

export function createBookHistory(host: HistoryHost) {
	let snapshots = $state<SnapshotRecord[]>([]);
	let compareId = $state<SnapshotId | null>(null);
	let reverting = $state<SnapshotRecord | null>(null);

	async function refresh(id: DocumentId | null = host.activeId()): Promise<void> {
		const list = id === null ? [] : await listSnapshots(id);
		// Drop a stale load if the selection changed underneath.
		if (id === host.activeId()) snapshots = list;
	}

	/** FR-080: full content copy of the active document, flushed first. */
	async function take(label: string | null): Promise<void> {
		const id = host.activeId();
		if (id === null) return;
		await host.flush();
		const record = await getDocument(id);
		if (!record) return;
		await takeSnapshot(id, record.content, label);
		await refresh(id);
	}

	/** FR-082, step 1: ask for confirmation (the dialog binds to `reverting`). */
	function requestRevert(id: SnapshotId): void {
		reverting = snapshots.find((s) => s.id === id) ?? null;
	}

	/** FR-082, step 2: safety snapshot first (revertToSnapshot), then reopen. */
	async function confirmRevert(): Promise<void> {
		const snapshot = reverting;
		reverting = null;
		if (!snapshot) return;
		await host.flush();
		await revertToSnapshot(snapshot.id);
		compareId = null;
		await host.reopen(snapshot.documentId);
		await refresh(snapshot.documentId);
	}

	return {
		get snapshots() {
			return snapshots;
		},
		/** Version preloading the history diff (FR-081 AC). */
		get compareId() {
			return compareId;
		},
		set compareId(id: SnapshotId | null) {
			compareId = id;
		},
		get reverting() {
			return reverting;
		},
		refresh,
		take,
		requestRevert,
		cancelRevert(): void {
			reverting = null;
		},
		confirmRevert
	};
}

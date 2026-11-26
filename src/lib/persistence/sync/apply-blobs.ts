// The OPFS side of applyRemoteStates (FR-141, design §6.2: "a record is written
// locally only after its blob is present in OPFS"). OPFS is not transactional
// and must never be awaited inside the record transaction, so:
//   Phase A (before, no transaction): merged diagram scenes go to NEW versioned
//     paths (`diagrams/<id>/scene-<clock>`) and incoming asset blobs to their
//     path when absent; nothing a live record references is overwritten.
//   After commit: blobs of deleted records, superseded versioned scenes and any
//     Phase-A blob that no committed record uses are removed.
import { db } from '../db';
import { blobExists, deleteBlob, deleteTree, writeBlob } from '../opfs';
import { getRow, type Row } from './apply-tx';
import { readExternalUnits, stateFromRowAndMeta } from './local-state';
import { canonical, mergeStates } from './merge';
import type { RecordState, SyncMetaRecord } from './types';

export interface DiagramPrep {
	/** The local version Phase A merged against (`diagramToken`). */
	token: string;
	/** The local scene value Phase A read (Phase B cannot read OPFS). */
	localScene?: unknown;
	/** Versioned blobs written for the merged scene; absent = keep the local refs. */
	refs?: { sceneRef: string; thumbnail: string };
}

export interface BlobPrep {
	diagrams: Map<string, DiagramPrep>;
	/** Paths known to hold an asset blob (present before, or written by Phase A). */
	readyBlobs: Set<string>;
	/** Asset blobs Phase A wrote: asset id → path. */
	assetWrites: Map<string, string>;
	/** A diagram's second and later states in one batch: deferred to the next apply. */
	duplicates: Set<RecordState>;
	/** Every path Phase A wrote (discarded if the transaction fails). */
	written: string[];
}

export interface CommitCleanup {
	deletedDiagrams: string[];
	deletedAssets: { pk: string; blobRef: string }[];
	/** Diagrams that committed Phase-A refs → the refs those replaced. */
	replacedRefs: Map<string, string[]>;
}

/** The local diagram's version; Phase B defers a state whose diagram changed since Phase A. */
export function diagramToken(row: Row | undefined, meta: SyncMetaRecord | undefined): string {
	if (meta?.deleted) return `deleted:${meta.deleted.at}`;
	if (!row) return 'none';
	return `scene:${meta && Object.hasOwn(meta.clocks, 'scene') ? meta.clocks.scene : ''}`;
}

async function write(prep: BlobPrep, path: string, blob: Blob): Promise<void> {
	prep.written.push(path);
	await writeBlob(path, blob);
}

/** A fresh versioned path; never one the live record still references. */
function versionedRef(pk: string, kind: 'scene' | 'thumbnail', clock: string, taken: Set<unknown>) {
	const ref = `diagrams/${pk}/${kind}-${clock}`;
	return taken.has(ref) ? `${ref}-${crypto.randomUUID()}` : ref;
}

function sceneParts(value: unknown): { json: string; thumbnail: string | null } {
	const v = typeof value === 'object' && value !== null ? (value as Row) : {};
	return {
		json: JSON.stringify(v.scene ?? { elements: [] }),
		thumbnail: typeof v.thumbnail === 'string' ? v.thumbnail : null
	};
}

async function prepareDiagram(remote: RecordState, prep: BlobPrep): Promise<DiagramPrep> {
	const { pk } = remote;
	// One read transaction: row and meta from the same moment.
	const [row, meta] = await db.transaction(
		'r',
		db.diagrams,
		db.syncMeta,
		async () => [await getRow('diagrams', pk), await db.syncMeta.get(['diagrams', pk])] as const
	);
	const external = row && !meta?.deleted ? await readExternalUnits('diagrams', row) : {};
	const local = stateFromRowAndMeta('diagrams', pk, row, meta, external);
	const merged = mergeStates(local, remote).state;
	const prepared: DiagramPrep = { token: diagramToken(row, meta), localScene: external.scene };

	const scene = merged.deleted ? undefined : merged.fields.scene;
	const localScene = local?.deleted ? undefined : local?.fields.scene;
	if (!scene || scene.absent) return prepared;
	if (localScene && canonical(localScene.value) === canonical(scene.value)) return prepared;

	const taken = new Set<unknown>([row?.sceneRef, row?.thumbnail]);
	const { json, thumbnail } = sceneParts(scene.value);
	const sceneRef = versionedRef(pk, 'scene', scene.clock, taken);
	await write(prep, sceneRef, new Blob([json], { type: 'application/json' }));
	let thumbRef = '';
	if (thumbnail !== null) {
		thumbRef = versionedRef(pk, 'thumbnail', scene.clock, taken);
		await write(prep, thumbRef, new Blob([thumbnail], { type: 'image/svg+xml' }));
	}
	prepared.refs = { sceneRef, thumbnail: thumbRef };
	return prepared;
}

async function prepareAsset(remote: RecordState, prep: BlobPrep): Promise<void> {
	const row = await getRow('assets', remote.pk);
	if (typeof row?.blobRef === 'string' && row.blobRef && (await blobExists(row.blobRef)))
		prep.readyBlobs.add(row.blobRef);
	if (remote.deleted) return;
	const projectId = remote.fields.projectId?.value;
	if (typeof projectId !== 'string') return;
	const path = `assets/${projectId}/${remote.pk}`; // = fromFieldValues' blobRef
	if (prep.readyBlobs.has(path)) return;
	if (await blobExists(path)) {
		prep.readyBlobs.add(path);
		return;
	}
	const blob = remote.fields.blob?.value;
	if (!(blob instanceof Blob)) return; // the record waits for its blob (deferred in Phase B)
	await write(prep, path, blob);
	prep.assetWrites.set(remote.pk, path);
	prep.readyBlobs.add(path);
}

/** Phase A. On failure the blobs written so far are removed and the error rethrown. */
export async function prepareBlobs(states: RecordState[]): Promise<BlobPrep> {
	const prep: BlobPrep = {
		diagrams: new Map(),
		readyBlobs: new Set(),
		assetWrites: new Map(),
		duplicates: new Set(),
		written: []
	};
	try {
		for (const state of states) {
			if (state.table === 'diagrams') {
				if (prep.diagrams.has(state.pk)) prep.duplicates.add(state);
				else prep.diagrams.set(state.pk, await prepareDiagram(state, prep));
			} else if (state.table === 'assets') {
				await prepareAsset(state, prep);
			}
		}
	} catch (err) {
		await discardBlobs(prep.written);
		throw err;
	}
	return prep;
}

/** Best-effort: a blob left behind is unreferenced garbage, never a broken record. */
async function quietly(op: () => Promise<void>): Promise<void> {
	try {
		await op();
	} catch {
		// ignore: see above
	}
}

export async function discardBlobs(paths: string[]): Promise<void> {
	for (const path of paths) await quietly(() => deleteBlob(path));
}

const isVersioned = (ref: string): boolean => /\/(scene|thumbnail)-[^/]+$/.test(ref);

/** After commit. Re-checks each record so a blob a newer local write uses is never removed. */
export async function cleanupAfterCommit(prep: BlobPrep, done: CommitCleanup): Promise<void> {
	for (const pk of done.deletedDiagrams)
		if (!(await getRow('diagrams', pk))) await quietly(() => deleteTree(`diagrams/${pk}`));
	for (const { pk, blobRef } of done.deletedAssets)
		if (!(await getRow('assets', pk))) await quietly(() => deleteBlob(blobRef));
	for (const [pk, prepared] of prep.diagrams) {
		if (!prepared.refs) continue;
		const replaced = done.replacedRefs.get(pk);
		// Committed: the replaced versioned blobs (the fixed `scene` path is
		// saveScene's to reuse). Not committed (deferred): this apply's own blobs.
		const stale = replaced
			? replaced.filter(isVersioned)
			: [prepared.refs.sceneRef, prepared.refs.thumbnail];
		const current = await getRow('diagrams', pk);
		for (const ref of stale)
			if (ref && ref !== current?.sceneRef && ref !== current?.thumbnail)
				await quietly(() => deleteBlob(ref));
	}
	for (const [pk, path] of prep.assetWrites)
		if ((await getRow('assets', pk))?.blobRef !== path) await quietly(() => deleteBlob(path));
}

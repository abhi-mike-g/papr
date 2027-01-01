// applyRemoteStates (FR-141, design §6.2): write record states pulled from the
// sync server into this device's database.
//   Phase A (apply-blobs.ts, no transaction): OPFS blobs first, so a record
//     never references a missing blob.
//   Phase B (ONE remote-apply transaction, IndexedDB only): merge each state
//     with the local one, write rows + metas (the capture middleware skips this
//     transaction, so metas are written here), keep conflict copies, run the
//     fix-ups. All-or-nothing: any failure rolls the whole batch back.
//   After commit (apply-blobs.ts): remove blobs nothing references any more.
import Dexie from 'dexie';
import { db } from '../db';
import {
	cleanupAfterCommit,
	diagramToken,
	discardBlobs,
	prepareBlobs,
	type BlobPrep,
	type CommitCleanup
} from './apply-blobs';
import { getMeta, getRow, placementOf, putRecord, type Row, type TxContext } from './apply-tx';
import { markRemoteApply, openClock } from './capture';
import { keepServerView } from './capture-meta';
import { createConflictCopy, type ConflictCopyRef } from './conflict-copy';
import { fromFieldValues, isSyncedSettingKey } from './fields';
import { emptyFacts, refuseEmbedMarkers, runFixups, type BatchFacts } from './fixups';
import { HLC_ZERO } from './hlc';
import { stateFromRowAndMeta } from './local-state';
import { canonical, mergeStates, sameState } from './merge';
import {
	SYNCED_TABLES,
	type Hlc,
	type RecordState,
	type SyncMetaRecord,
	type SyncedTable
} from './types';

export type { ConflictCopyRef } from './conflict-copy';

export interface ApplyOptions {
	/** Joining a profile: the profile's settings win over this device's (design §6.2). */
	preferRemoteSettings?: boolean;
}

export interface ApplyResult {
	/** Every record whose row or meta changed here, copies and fix-ups included. */
	changed: { table: SyncedTable; pk: string }[];
	conflictCopies: ConflictCopyRef[];
	/** States not applied this time (blob not here yet, diagram changed meanwhile): retry. */
	deferred: RecordState[];
}

interface Batch extends TxContext {
	opts: ApplyOptions;
	prep: BlobPrep;
	facts: BatchFacts;
	copies: ConflictCopyRef[];
	deferred: RecordState[];
	cleanup: CommitCleanup;
	/** Diagram deletes held back until every document is written (F5 needs them). */
	diagramDeletes: { pk: string; row: Row; meta: SyncMetaRecord }[];
}

/** The newest clock anywhere in the batch (unit clocks and marker clocks). */
function newestClock(states: RecordState[]): Hlc {
	let newest = HLC_ZERO;
	const see = (h: Hlc) => {
		if (h > newest) newest = h;
	};
	for (const s of states) {
		for (const f of Object.values(s.fields)) see(f.clock);
		if (!s.deleted) continue;
		see(s.deleted.at);
		for (const h of Object.values(s.deleted.seen)) see(h);
		for (const f of Object.values(s.deleted.last ?? {})) see(f.clock);
	}
	return newest;
}

/**
 * The merged record's row; undefined = an asset whose blob is not in OPFS yet
 * (defer, so the record never appears with a broken reference). An asset row
 * that already exists here at the same path is written regardless: deferring
 * it would protect nothing, and would retry forever if no device has the blob.
 */
function rowOf(batch: Batch, merged: RecordState, local: Row | undefined): Row | undefined {
	const { table, pk } = merged;
	const values: Row = {};
	for (const [unit, f] of Object.entries(merged.fields)) if (!f.absent) values[unit] = f.value;
	const row = fromFieldValues(table, pk, values);
	if (table === 'assets') {
		const ready = batch.prep.readyBlobs.has(String(row.blobRef));
		return ready || local?.blobRef === row.blobRef ? row : undefined;
	}
	if (table !== 'diagrams') return row;
	const refs = batch.prep.diagrams.get(pk)?.refs;
	if (refs) return { ...row, ...refs };
	return {
		...row,
		sceneRef: local?.sceneRef ?? '',
		thumbnail: local?.thumbnail ?? '',
		updatedAt: local?.updatedAt ?? row.updatedAt
	};
}

const contentClockOf = (remote: RecordState): Hlc | undefined =>
	remote.table === 'documents' && Object.hasOwn(remote.fields, 'content')
		? remote.fields.content.clock
		: undefined;

/**
 * documents: the content clock now integrated = the remote's, when it carries content. That
 * also settles any push without an answer: the server's latest state is the one that counts.
 */
function serverViewOf(remote: RecordState, meta: SyncMetaRecord | undefined) {
	if (remote.table !== 'documents') return {};
	const clock = contentClockOf(remote);
	return clock === undefined ? keepServerView(meta) : { contentBase: clock };
}

/** The content this device last had in common with the server, as this remote state shows it. */
function contentBaseFor(remote: RecordState, meta: SyncMetaRecord | undefined): Hlc | undefined {
	const clock = contentClockOf(remote);
	// Our own push coming back after its reply was lost: the local text continues from it.
	return clock !== undefined && meta?.contentSent?.includes(clock) ? clock : meta?.contentBase;
}

function unchanged(row: Row | undefined, next: Row | undefined, meta: unknown, nextMeta: unknown) {
	return (
		meta !== undefined &&
		canonical(row ?? null) === canonical(next ?? null) &&
		canonical(meta) === canonical(nextMeta)
	);
}

function noteDeleted(batch: Batch, table: SyncedTable, pk: string, row: Row | undefined): void {
	const { facts, cleanup } = batch;
	if (table === 'documents') facts.deletedDocs.add(pk);
	else if (table === 'projects') facts.deletedProjects.add(pk);
	else if (table === 'folders') facts.deletedFolders.add(pk);
	else if (table === 'diagrams' && row) cleanup.deletedDiagrams.push(pk);
	else if (table === 'assets' && typeof row?.blobRef === 'string')
		cleanup.deletedAssets.push({ pk, blobRef: row.blobRef });
}

function noteLive(batch: Batch, remote: RecordState, before: Row | undefined, row: Row): void {
	const { table, pk } = remote;
	if (table === 'projects') batch.facts.liveProjects.add(pk);
	if (table !== 'documents') return;
	batch.facts.liveDocs.add(pk);
	if (!remote.deleted) batch.facts.arrivedLive.add(pk);
	const prior = before ? placementOf(before) : null;
	if (!prior || prior.parentId !== placementOf(row).parentId) batch.facts.movedDocs.set(pk, prior);
}

async function applyOne(batch: Batch, remote: RecordState): Promise<void> {
	const { table, pk } = remote;
	const [row, meta] = await Promise.all([getRow(table, pk), getMeta(table, pk)]);
	const live = row !== undefined && !meta?.deleted;
	let external: Row = {};
	if (table === 'diagrams') {
		const prepared = batch.prep.diagrams.get(pk);
		// Changed locally since Phase A merged it (e.g. the canvas autosaved): retry later.
		if (!prepared || prepared.token !== diagramToken(row, meta)) {
			batch.deferred.push(remote);
			return;
		}
		if (live) external = { scene: prepared.localScene };
	} else if (table === 'assets' && live && batch.prep.readyBlobs.has(String(row.blobRef))) {
		external = { blob: null }; // present in OPFS; only its clock takes part in the merge
	}

	if (remote.deleted && (table === 'documents' || table === 'projects'))
		batch.facts.markersIn.add(`${table}:${pk}`);
	const local = stateFromRowAndMeta(table, pk, row, meta, external);
	const {
		state: merged,
		loser,
		restamp
	} = mergeStates(local, remote, {
		contentBase: contentBaseFor(remote, meta),
		preferRemote: table === 'settings' && batch.opts.preferRemoteSettings === true
	});
	if (restamp.length > 0) {
		const tick = batch.clock.tick();
		for (const unit of restamp) merged.fields[unit] = { ...merged.fields[unit], clock: tick };
	}
	const nextMeta: SyncMetaRecord = {
		table,
		pk,
		clocks: Object.fromEntries(Object.entries(merged.fields).map(([u, f]) => [u, f.clock])),
		...(merged.deleted ? { deleted: merged.deleted } : {}),
		...serverViewOf(remote, meta),
		dirty: restamp.length > 0 || !sameState(merged, remote) ? 1 : 0
	};

	if (merged.deleted) {
		const before = live ? row : undefined;
		if (table === 'diagrams' && before) {
			batch.diagramDeletes.push({ pk, row: before, meta: nextMeta });
			return;
		}
		if (!unchanged(row, undefined, meta, nextMeta))
			await putRecord(batch, table, pk, undefined, nextMeta);
		noteDeleted(batch, table, pk, before);
		return;
	}

	const next = rowOf(batch, merged, live ? row : undefined);
	if (!next) {
		batch.deferred.push(remote);
		return;
	}
	if (!unchanged(row, next, meta, nextMeta)) {
		await putRecord(batch, table, pk, next, nextMeta);
		const refs = table === 'diagrams' ? batch.prep.diagrams.get(pk)?.refs : undefined;
		if (refs) {
			const old = [row?.sceneRef, row?.thumbnail].filter((r): r is string => typeof r === 'string');
			batch.cleanup.replacedRefs.set(pk, old);
		}
	}
	noteLive(batch, remote, live ? row : undefined, next);

	if (table === 'documents' && loser) {
		const copy = await createConflictCopy(batch, next, loser);
		if (!copy) return;
		batch.copies.push(copy.ref);
		batch.facts.liveDocs.add(copy.documentId);
		if (copy.projectId) batch.facts.liveProjects.add(copy.projectId);
	}
}

/** F5 first (it needs every document of the batch written), then the remaining deletes. */
async function applyDiagramDeletes(batch: Batch): Promise<void> {
	const refused = await refuseEmbedMarkers(batch, batch.diagramDeletes);
	for (const { pk, row, meta } of batch.diagramDeletes) {
		if (refused.has(pk)) continue;
		await putRecord(batch, 'diagrams', pk, undefined, meta);
		noteDeleted(batch, 'diagrams', pk, row);
	}
}

/** Phase B: runs inside the remote-apply transaction. Only IndexedDB is awaited. */
async function applyInTransaction(
	states: RecordState[],
	options: ApplyOptions,
	prep: BlobPrep
): Promise<Batch> {
	const clock = await openClock(
		() =>
			db.syncState
				.get('hlc')
				.then((r) => (typeof r?.value === 'string' ? (r.value as Hlc) : undefined)),
		(h) => db.syncState.put({ key: 'hlc', value: h }).then(() => undefined),
		db.sync
	);
	// Receiving the newest incoming clock (before any tick) orders every later
	// tick — restamps, copies, fix-ups, the next local edit — after all of them.
	const newest = newestClock(states);
	if (newest > HLC_ZERO) clock.receive(newest);
	const batch: Batch = {
		clock,
		changed: new Map(),
		opts: options,
		prep,
		facts: emptyFacts(),
		copies: [],
		deferred: [],
		cleanup: { deletedDiagrams: [], deletedAssets: [], replacedRefs: new Map() },
		diagramDeletes: []
	};
	for (const state of states) {
		if (prep.duplicates.has(state)) batch.deferred.push(state);
		else await applyOne(batch, state);
	}
	await applyDiagramDeletes(batch);
	await runFixups(batch, batch.facts);
	await clock.flush();
	return batch;
}

/**
 * Merge pulled record states into this device's database (FR-141): per-field
 * merge, conflict copies for concurrent content edits, fix-ups after deletes
 * and moves. All-or-nothing for the records; must not run inside a transaction.
 */
export async function applyRemoteStates(
	states: RecordState[],
	options: ApplyOptions = {}
): Promise<ApplyResult> {
	// The remote-apply tag marks the IDBTransaction, which a nested transaction
	// shares with its caller: every write of the outer one would skip capture.
	if (Dexie.currentTransaction)
		throw new Error('applyRemoteStates must not run inside a transaction');
	const incoming = states.filter((s) => s.table !== 'settings' || isSyncedSettingKey(s.pk));
	const prep = await prepareBlobs(incoming);
	let batch: Batch;
	try {
		const tables = [...SYNCED_TABLES.map((t) => db.table(t)), db.syncMeta, db.syncState];
		// An `async` scope: Dexie only keeps its transaction zone across native
		// awaits (zone echoing) for async scope functions.
		batch = await db.transaction('rw', tables, async (tx) => {
			markRemoteApply(tx);
			return await applyInTransaction(incoming, options, prep);
		});
	} catch (err) {
		await discardBlobs(prep.written);
		throw err;
	}
	await cleanupAfterCommit(prep, batch.cleanup);
	return {
		changed: [...batch.changed.values()],
		conflictCopies: batch.copies,
		deferred: batch.deferred
	};
}

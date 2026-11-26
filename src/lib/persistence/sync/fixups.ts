// Post-merge fix-ups (FR-141, design §6.2 "Delete vs edit" + "Tree moves").
// Per-record merges can leave a tree no single device ever had: a surviving
// document in a deleted project or under a deleted parent, a project in a
// deleted dashboard folder, a move cycle, or a GC'd diagram that is still
// embedded here. Each fix-up runs inside applyRemoteStates' transaction after
// the batch's merged records are written, and every fix is re-stamped with a
// fresh tick and marked dirty, so it wins and propagates like an edit.
import { db } from '../db';
import { collectEmbedIds } from '$lib/shared/pm-embeds';
import { fromFieldValues } from './fields';
import {
	getMeta,
	getRow,
	isLive,
	nextRootOrder,
	restampRecord,
	type Placement,
	type Row,
	type TxContext
} from './apply-tx';

/** What one batch did, for the fix-ups to inspect (record ids). */
export interface BatchFacts {
	/** Documents this batch left live (received live, kept against a marker, conflict copies): F1/F2 candidates. */
	liveDocs: Set<string>;
	/** Documents whose incoming state in this batch was live (not a marker). */
	arrivedLive: Set<string>;
	/** `table:pk` of the documents and projects whose incoming state in this batch was a delete marker. */
	markersIn: Set<string>;
	/** Projects live after the batch's writes. */
	liveProjects: Set<string>;
	/** Documents whose parent this batch changed → their placement before (null: not live before). */
	movedDocs: Map<string, Placement | null>;
	/** Records the batch's merged state deletes. */
	deletedDocs: Set<string>;
	deletedProjects: Set<string>;
	deletedFolders: Set<string>;
}

export function emptyFacts(): BatchFacts {
	return {
		liveDocs: new Set(),
		arrivedLive: new Set(),
		markersIn: new Set(),
		liveProjects: new Set(),
		movedDocs: new Map(),
		deletedDocs: new Set(),
		deletedProjects: new Set(),
		deletedFolders: new Set()
	};
}

/**
 * May F1/F2 act for live document `pk`, whose project or parent `holder`
 * (`table:pk`) is deleted? A delete loses only to edits it had not seen (R14), and
 * acting re-stamps, so acting for a document the deleter did delete resurrects it.
 * - Unpushed local state (`dirty`): yes. This includes a document kept against an
 *   incoming marker (its merge never equals the marker) and a conflict copy.
 * - Arrived live in this batch, clean: only if the holder's marker did NOT arrive
 *   in this same batch (R17). A deleter may push its cascade over several pushes
 *   (listDirty caps each one), so a live state sharing a batch with the holder's
 *   marker can predate the delete while its own marker is still on its way. Pull
 *   pages are seq-ordered: a pre-delete state arrives in an earlier batch (holder
 *   still live, no fix-up) or in the marker's batch (excluded here). A live
 *   arrival whose holder was deleted earlier (the marker is local) is an edit or a
 *   creation that delete never saw: rescued.
 * - Clean and not in this batch: no. Its own marker may be on a later page.
 */
async function mayActFor(facts: BatchFacts, pk: string, holder: string): Promise<boolean> {
	if ((await getMeta('documents', pk))?.dirty === 1) return true;
	return facts.arrivedLive.has(pk) && !facts.markersIn.has(holder);
}

/** A record is gone for a fix-up only when it carries a delete marker (unknown = not arrived yet). */
async function isDeleted(table: 'documents' | 'folders', pk: string): Promise<boolean> {
	if (await getRow(table, pk)) return false;
	return !isLive(await getMeta(table, pk));
}

/**
 * F5: a diagram marker (e.g. another device's orphan GC) whose ownerRef is not a
 * project id but an embed id a live document here still references is refused:
 * the local record stays and is re-stamped so it is restored where it was deleted.
 * Returns the refused diagram ids.
 */
export async function refuseEmbedMarkers(
	ctx: TxContext,
	pending: { pk: string; row: Row }[]
): Promise<Set<string>> {
	const refused = new Set<string>();
	if (pending.length === 0) return refused;
	const embedIds = new Set<string>();
	for (const doc of await db.documents.toArray()) collectEmbedIds(doc.content, embedIds);
	for (const { pk, row } of pending) {
		const ownerRef = row.ownerRef;
		if (typeof ownerRef !== 'string' || !embedIds.has(ownerRef)) continue;
		if (await getRow('projects', ownerRef)) continue;
		await restampRecord(ctx, 'diagrams', pk, row, 'all');
		refused.add(pk);
	}
	return refused;
}

/** F1: a surviving document whose project is deleted restores the project from the marker's `last`. */
async function restoreProjects(ctx: TxContext, facts: BatchFacts): Promise<void> {
	const docs = new Set(facts.liveDocs);
	for (const pid of facts.deletedProjects)
		for (const id of await db.documents.where('projectId').equals(pid).primaryKeys()) docs.add(id);
	for (const id of docs) {
		const pid = (await getRow('documents', id))?.projectId;
		if (typeof pid !== 'string' || (await getRow('projects', pid))) continue;
		// No marker (the project has not arrived yet) or no `last`: leave the document alone.
		const last = (await getMeta('projects', pid))?.deleted?.last;
		if (!last || !(await mayActFor(facts, id, `projects:${pid}`))) continue;
		const values: Row = {};
		for (const [unit, f] of Object.entries(last)) if (!f.absent) values[unit] = f.value;
		await restampRecord(ctx, 'projects', pid, fromFieldValues('projects', pid, values), 'all');
		facts.liveProjects.add(pid);
	}
}

/** True iff following parents up from `pk` comes back to `pk`. */
async function inCycle(pk: string): Promise<boolean> {
	const seen = new Set([pk]);
	let cur: unknown = (await getRow('documents', pk))?.parentId;
	while (typeof cur === 'string') {
		if (cur === pk) return true;
		if (seen.has(cur)) return false; // a cycle above, not through pk
		seen.add(cur);
		cur = (await getRow('documents', cur))?.parentId;
	}
	return false;
}

/**
 * F4: an incoming placement that closes a cycle is dropped: the document goes
 * back to its placement before the batch (root if it had none, or if that is
 * still cyclic because other incoming moves were reverted around it). Repeats
 * until no moved document sits in a cycle; each one changes at most twice.
 */
async function dropCyclicMoves(ctx: TxContext, facts: BatchFacts): Promise<void> {
	const stage = new Map<string, 'moved' | 'reverted'>();
	for (const pk of facts.movedDocs.keys()) stage.set(pk, 'moved');
	let progressed = true;
	while (progressed) {
		progressed = false;
		for (const [pk, s] of [...stage]) {
			if (!(await inCycle(pk))) continue;
			const row = await getRow('documents', pk);
			if (!row) {
				stage.delete(pk);
				continue;
			}
			const prior = s === 'moved' ? facts.movedDocs.get(pk) : null;
			const placement = prior ?? { parentId: null, order: await nextRootOrder(row.projectId, pk) };
			await restampRecord(ctx, 'documents', pk, { ...row, ...placement }, ['placement']);
			if (prior) stage.set(pk, 'reverted');
			else stage.delete(pk);
			progressed = true;
		}
	}
}

/** F2: a surviving document whose parent is a deleted document moves to the binder root. */
async function rehomeOrphanedChildren(ctx: TxContext, facts: BatchFacts): Promise<void> {
	const docs = new Set(facts.liveDocs);
	for (const id of facts.deletedDocs)
		for (const child of await db.documents.where('parentId').equals(id).primaryKeys())
			docs.add(child);
	for (const pk of docs) {
		const row = await getRow('documents', pk);
		const parentId = row?.parentId;
		if (!row || typeof parentId !== 'string' || !(await isDeleted('documents', parentId))) continue;
		if (!(await mayActFor(facts, pk, `documents:${parentId}`))) continue;
		const order = await nextRootOrder(row.projectId, pk);
		await restampRecord(ctx, 'documents', pk, { ...row, parentId: null, order }, ['placement']);
	}
}

/** F3: a live project whose dashboard folder is deleted gets `folderId: null`. */
async function clearDeletedFolders(ctx: TxContext, facts: BatchFacts): Promise<void> {
	const projects = new Set(facts.liveProjects);
	for (const fid of facts.deletedFolders)
		for (const pid of await db.projects.where('folderId').equals(fid).primaryKeys())
			projects.add(pid);
	for (const pk of projects) {
		const row = await getRow('projects', pk);
		const folderId = row?.folderId;
		if (!row || typeof folderId !== 'string' || !(await isDeleted('folders', folderId))) continue;
		await restampRecord(ctx, 'projects', pk, { ...row, folderId: null }, ['folderId']);
	}
}

/** F1–F4, in an order where each sees the previous ones' results (F5 runs before the diagram deletes). */
export async function runFixups(ctx: TxContext, facts: BatchFacts): Promise<void> {
	await restoreProjects(ctx, facts);
	await dropCyclicMoves(ctx, facts);
	await rehomeOrphanedChildren(ctx, facts);
	await clearDeletedFolders(ctx, facts);
}

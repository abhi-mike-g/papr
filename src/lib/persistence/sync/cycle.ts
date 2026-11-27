// The sync cycle (FR-140, FR-141; design §6.5): pull → apply → conditional
// push, over any SyncTransport (S2/S4 plug the real network one in).
//   1. Re-apply the states an earlier cycle had to defer (blob not here yet,
//      diagram changed mid-apply); keep those that still cannot apply.
//   2. Pull every page since the cursor; validate it (a bad state is reported,
//      never applied), keep the last state per record, apply it, retry its
//      deferred states, then save the cursor together with what is still
//      deferred — a deferred state never holds the cursor back.
//   3. Push dirty records in batches, based on the pulled cursor. A stale
//      reply (a pushed record changed on the server since) starts another
//      round: pull, merge, push again. The cursor moves only by pulling.
import { db } from '../db';
import { applyRemoteStates, type ApplyOptions, type ConflictCopyRef } from './apply';
import { parseHlc } from './hlc';
import { getCursor, listDirty, markPushed, setCursor, type MetaKey } from './local-state';
import { sameState } from './merge';
import { SYNCED_TABLES, type Hlc, type RecordState, type SyncedTable } from './types';

export interface PullPage {
	states: RecordState[];
	cursor: number;
	more: boolean;
}

/**
 * The client end of the sync server protocol (S2/S4 implement it over the
 * network; test-harness.ts's fake server in memory). The cycle relies on:
 * - push(states, baseCursor) is all-or-nothing. It is rejected as 'stale', and
 *   then stores nothing, when any pushed record changed after `baseCursor`: that
 *   record key's latest server seq is > baseCursor, counting this device's own
 *   earlier batches too. An accepted push assigns strictly increasing seqs, one
 *   per state, in batch order.
 * - pull(since) returns only the latest state per record with seq > since,
 *   ascending by seq, delete markers included. The page cursor is the last
 *   returned state's seq when `more`; otherwise it is >= every seq returned. It
 *   is read in the same server DB transaction as the rows, so nothing committed
 *   meanwhile is skipped.
 * - Within one server epoch the cursor never goes backwards; a server reset or
 *   wipe must be detectable by the client (never just a smaller cursor).
 * - Blob units (an asset's `blob`) are real Blobs before `pull` resolves.
 */
export interface SyncTransport {
	pull(since: number): Promise<PullPage>;
	/** Rejected as 'stale' when any pushed record changed on the server after baseCursor. */
	push(
		states: RecordState[],
		baseCursor: number
	): Promise<{ ok: true } | { ok: false; reason: 'stale' }>;
}

/** A pulled state that failed validation: skipped, never applied. */
export interface RejectedState {
	table: string;
	pk: string;
	reason: string;
}

export interface CycleResult {
	/** States the server returned (rejected ones included). */
	pulled: number;
	/** States the server accepted. */
	pushed: number;
	conflictCopies: ConflictCopyRef[];
	changed: { table: SyncedTable; pk: string }[];
	/** States still waiting to apply after this cycle; kept for the next one. */
	deferred: number;
	rejected: RejectedState[];
}

export type CycleOptions = ApplyOptions & { maxRounds?: number };

const DEFERRED_KEY = 'deferred';
/** Records per push batch (one listDirty page). */
const PUSH_BATCH = 200;
/** Immediate re-applies of a batch's deferred states before they are stored. */
const RETRIES = 3;
const HLC_SHAPE = /^[0-9a-z]{9}-[0-9a-z]{4}-/;

const keyOf = (s: RecordState): string => `${s.table}:${s.pk}`;

function isHlc(value: unknown): value is Hlc {
	if (typeof value !== 'string' || !HLC_SHAPE.test(value)) return false;
	const { ms, counter } = parseHlc(value as Hlc);
	return Number.isFinite(ms) && Number.isFinite(counter);
}

const isObject = (v: unknown): v is Record<string, unknown> =>
	typeof v === 'object' && v !== null && !Array.isArray(v);

/** The first clock in `map` (unit → field or clock) that is not a valid HLC. */
function badClock(map: Record<string, unknown>, clockOf: (v: unknown) => unknown) {
	return Object.entries(map).find(([, v]) => !isHlc(clockOf(v)))?.[0];
}

const fieldClock = (f: unknown): unknown => (isObject(f) ? f.clock : undefined);

/** Why a pulled state cannot be applied; undefined when it is well-formed. */
function problemOf(s: Record<string, unknown>): string | undefined {
	if (!(SYNCED_TABLES as readonly unknown[]).includes(s.table)) return 'unknown table';
	if (typeof s.pk !== 'string' || s.pk === '') return 'missing primary key';
	if (!isObject(s.fields)) return 'malformed fields';
	const unit = badClock(s.fields, fieldClock);
	if (unit !== undefined) return `malformed clock: ${unit}`;
	if (s.deleted === undefined) return undefined;
	const m = s.deleted;
	if (!isObject(m) || !isObject(m.seen)) return 'malformed delete marker';
	if (!isHlc(m.at)) return 'malformed delete marker: at';
	const seen = badClock(m.seen, (c) => c);
	if (seen !== undefined) return `malformed delete marker: seen.${seen}`;
	if (m.last === undefined) return undefined;
	if (!isObject(m.last)) return 'malformed delete marker: last';
	const last = badClock(m.last, fieldClock);
	return last === undefined ? undefined : `malformed delete marker: last.${last}`;
}

/** The page's well-formed states, the last one per record (in its position); the rest rejected. */
function validPage(states: unknown[], rejected: RejectedState[]): RecordState[] {
	const kept = new Map<string, RecordState>();
	for (const s of states) {
		const obj = isObject(s) ? s : {};
		const reason = problemOf(obj);
		if (reason !== undefined) {
			rejected.push({
				table: typeof obj.table === 'string' ? obj.table : String(obj.table),
				pk: typeof obj.pk === 'string' ? obj.pk : String(obj.pk),
				reason
			});
			continue;
		}
		const state = s as RecordState;
		kept.delete(keyOf(state));
		kept.set(keyOf(state), state);
	}
	return [...kept.values()];
}

interface Totals {
	pulled: number;
	pushed: number;
	conflictCopies: ConflictCopyRef[];
	changed: Map<string, { table: SyncedTable; pk: string }>;
	rejected: RejectedState[];
}

/** Apply, then re-apply what was deferred up to RETRIES times; returns what is still deferred. */
async function applyWithRetries(
	states: RecordState[],
	opts: ApplyOptions,
	totals: Totals
): Promise<RecordState[]> {
	let pending = states;
	for (let attempt = 0; pending.length > 0 && attempt <= RETRIES; attempt++) {
		const res = await applyRemoteStates(pending, opts);
		for (const c of res.changed) totals.changed.set(`${c.table}:${c.pk}`, c);
		totals.conflictCopies.push(...res.conflictCopies);
		pending = res.deferred;
	}
	return pending;
}

async function loadDeferred(): Promise<RecordState[]> {
	const value = (await db.syncState.get(DEFERRED_KEY))?.value;
	return Array.isArray(value) ? (value as RecordState[]) : [];
}

/** The deferred states and (optionally) the cursor, in one transaction. */
async function saveProgress(deferred: Map<string, RecordState>, cursor?: number): Promise<void> {
	await db.transaction('rw', db.syncState, async () => {
		if (cursor !== undefined) await setCursor(cursor);
		if (deferred.size > 0)
			await db.syncState.put({ key: DEFERRED_KEY, value: [...deferred.values()] });
		else await db.syncState.delete(DEFERRED_KEY);
	});
}

/** Step 2: every page since the cursor. `deferred` (by record) is updated in place. */
async function pullAll(
	transport: SyncTransport,
	opts: ApplyOptions,
	totals: Totals,
	deferred: Map<string, RecordState>
): Promise<void> {
	let since = await getCursor();
	for (;;) {
		const page = await transport.pull(since);
		// Never skip a page silently: its cursor would move past states never applied.
		if (!Array.isArray(page.states)) throw new Error('sync pull: malformed page (no states list)');
		const states: unknown[] = page.states;
		if (!Number.isSafeInteger(page.cursor) || page.cursor < 0)
			throw new Error(`sync pull: invalid cursor ${String(page.cursor)}`);
		totals.pulled += states.length;
		const valid = validPage(states, totals.rejected);
		const still = await applyWithRetries(valid, opts, totals);
		// A later state of a record supersedes a stored deferred one.
		for (const s of valid) deferred.delete(keyOf(s));
		for (const s of still) deferred.set(keyOf(s), s);
		await saveProgress(deferred, page.cursor);
		if (!page.more) return;
		if (page.cursor <= since) throw new Error('sync pull: the cursor did not advance');
		since = page.cursor;
	}
}

/**
 * Step 3: push dirty records, one listDirty page per batch, paging by key to
 * the end; then another pass from the start for records dirtied meanwhile,
 * until a pass pushes nothing. True when nothing is left to push; false on a
 * stale reply (pull again first). A record pushed this round that is still
 * dirty with the same state is not sent again (a guard against a record that
 * can never clear); it never stops the pages after it.
 */
async function pushAll(transport: SyncTransport, totals: Totals): Promise<boolean> {
	const baseCursor = await getCursor();
	const sent = new Map<string, RecordState>();
	let after: MetaKey | undefined;
	let pushedThisPass = false;
	for (;;) {
		const page = await listDirty(PUSH_BATCH, after);
		if (page.length === 0) {
			if (!pushedThisPass) return true;
			after = undefined;
			pushedThisPass = false;
			continue;
		}
		const last = page[page.length - 1];
		after = [last.table, last.pk];
		const batch = page.filter((s) => {
			const prev = sent.get(keyOf(s));
			return !prev || !sameState(prev, s);
		});
		if (batch.length === 0) continue;
		const res = await transport.push(batch, baseCursor);
		if (!res.ok) return false;
		await markPushed(batch);
		totals.pushed += batch.length;
		pushedThisPass = true;
		for (const s of batch) sent.set(keyOf(s), s);
	}
}

/**
 * One sync cycle (FR-140, FR-141): re-apply deferred states, pull and apply
 * every page, push what is dirty; up to `maxRounds` (default 5) pull/push
 * rounds while pushes come back stale. Records still dirty after the last
 * round are pushed by a later cycle. Must not run inside a transaction.
 */
export async function syncCycle(
	transport: SyncTransport,
	opts: CycleOptions = {}
): Promise<CycleResult> {
	const { maxRounds = 5, ...applyOpts } = opts;
	const totals: Totals = {
		pulled: 0,
		pushed: 0,
		conflictCopies: [],
		changed: new Map(),
		rejected: []
	};
	const deferred = new Map<string, RecordState>();
	const stored = await loadDeferred();
	if (stored.length > 0) {
		for (const s of await applyWithRetries(stored, applyOpts, totals)) deferred.set(keyOf(s), s);
		await saveProgress(deferred);
	}
	for (let round = 0; round < maxRounds; round++) {
		await pullAll(transport, applyOpts, totals, deferred);
		if (await pushAll(transport, totals)) break;
	}
	return {
		pulled: totals.pulled,
		pushed: totals.pushed,
		conflictCopies: totals.conflictCopies,
		changed: [...totals.changed.values()],
		deferred: deferred.size,
		rejected: totals.rejected
	};
}

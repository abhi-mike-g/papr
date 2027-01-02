// Push and pull (FR-144): the server half of the SyncTransport contract written
// out in src/lib/persistence/sync/cycle.ts. Records are opaque here: an HMAC key,
// ciphertext, and whether the record is a deletion.
import type { Database } from 'bun:sqlite';
import type { Context, Route } from './app';
import { authenticate } from './auth';
import { isBytes32, readJson, type Json } from './body';
import { apiError, type ErrorCode } from './errors';

/** A full client batch (200 records) of long chapters fits; larger ones must split. */
const MAX_PUSH_BYTES = 16 * 1024 * 1024;
const MAX_PUSH_RECORDS = 1000;
/** A page ends at whichever comes first; it always holds at least one record. */
const PAGE_RECORDS = 200;
const PAGE_BYTES = 4 * 1024 * 1024;

interface WireRecord {
	key: string;
	deleted: boolean;
	/** Ciphertext, base64url. */
	data: string;
}

interface History {
	epoch: string;
	seq: number;
	marker_floor: number;
}

type Refusal = Extract<ErrorCode, 'stale' | 'epoch_changed' | 'cursor_expired'>;

const REFUSALS: Record<Refusal, string> = {
	stale: 'A pushed record changed on the server since baseCursor; pull, merge and push again.',
	epoch_changed:
		"This server's history was reset. Upload everything again and download from the start.",
	cursor_expired:
		'This device was away longer than deletions are kept. Reconcile against a full download.'
};

/**
 * The epoch string a client holds is opaque to it. Inside: the profile's epoch,
 * and the marker floor when this device's download from the start began. The
 * second part is what tells a download that is still below the floor (fine: those
 * deletions predate it) from a device that stopped there and came back later.
 */
const epochToken = (h: History): string => `${h.epoch}.${h.marker_floor}`;

/**
 * Whether `cursor` can continue in this profile's history; if not, why.
 * The order matters: a reset history must never look like an expired cursor, or
 * the device would take records the server lost for records deleted elsewhere.
 */
function checkHistory(
	db: Database,
	profileId: string,
	h: History,
	token: string,
	cursor: number
): Refusal | undefined {
	const dot = token.lastIndexOf('.');
	if (token.slice(0, dot) !== h.epoch) return 'epoch_changed';
	if (cursor > h.seq) {
		// Only a restored backup puts a device ahead of the server. Devices that are
		// not ahead lost records too, so the whole profile starts a new epoch.
		db.run('UPDATE profiles SET epoch = ? WHERE id = ?', [crypto.randomUUID(), profileId]);
		return 'epoch_changed';
	}
	const startedAt = Number(token.slice(dot + 1)) || 0;
	return h.marker_floor > Math.max(cursor, startedAt) ? 'cursor_expired' : undefined;
}

function historyOf(db: Database, profileId: string): History {
	const row = db
		.query<History, [string]>('SELECT epoch, seq, marker_floor FROM profiles WHERE id = ?')
		.get(profileId);
	if (!row) throw new Error('an authenticated device has no profile');
	return row;
}

const isCursor = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0;

const refuse = (code: Refusal) => apiError(code, REFUSALS[code]);

/** The last seq of the page after `since`, chosen from sizes alone; undefined when it holds the rest. */
function pageEnd(db: Database, profileId: string, since: number): number | undefined {
	const rows = db
		.query<{ seq: number; size: number }, [string, number, number]>(
			'SELECT seq, length(ciphertext) AS size FROM records WHERE profile_id = ? AND seq > ? ORDER BY seq LIMIT ?'
		)
		.all(profileId, since, PAGE_RECORDS + 1);
	let bytes = 0;
	for (const [i, row] of rows.entries()) {
		bytes += row.size;
		if (i > 0 && (i === PAGE_RECORDS || bytes > PAGE_BYTES)) return rows[i - 1]?.seq;
	}
	return undefined;
}

/** One page after `since`, and the cursor to continue from. Call inside a transaction. */
function readPage(db: Database, profileId: string, h: History, since: number) {
	const end = pageEnd(db, profileId, since);
	const cursor = end ?? h.seq;
	const records = db
		.query<
			{ record_key: string; deleted: number; ciphertext: Uint8Array },
			[string, number, number]
		>(
			'SELECT record_key, deleted, ciphertext FROM records WHERE profile_id = ? AND seq > ? AND seq <= ? ORDER BY seq'
		)
		.all(profileId, since, cursor)
		.map((r): WireRecord => ({
			key: r.record_key,
			deleted: r.deleted === 1,
			data: Buffer.from(r.ciphertext).toString('base64url')
		}));
	return { records, cursor, more: end !== undefined };
}

function pull(ctx: Context): Response {
	const { db, url } = ctx;
	const { profileId } = authenticate(ctx);
	const token = url.searchParams.get('epoch');
	const raw = url.searchParams.get('since') ?? '0';
	const since = Number(raw);
	if (!/^\d+$/.test(raw) || !isCursor(since))
		throw apiError('bad_request', 'since must be a whole number, 0 or more.');
	if (token === null && since > 0)
		throw apiError('bad_request', 'since needs the epoch it belongs to.');
	// The rows and the cursor come from one transaction, so nothing committed in
	// between can be skipped. Refusals return (not throw): a new epoch must commit.
	const result = db
		.transaction(() => {
			const h = historyOf(db, profileId);
			const refusal = token === null ? undefined : checkHistory(db, profileId, h, token, since);
			if (refusal) return refusal;
			return { epoch: token ?? epochToken(h), ...readPage(db, profileId, h, since) };
		})
		.immediate();
	if (typeof result === 'string') throw refuse(result);
	return Response.json(result);
}

function wireRecords(body: Json): WireRecord[] {
	const list = body.records;
	if (!Array.isArray(list) || list.length > MAX_PUSH_RECORDS)
		throw apiError('bad_request', `records must be a list of at most ${MAX_PUSH_RECORDS}.`);
	return list.map((r: unknown, i) => {
		const bad = (what: string) => apiError('bad_request', `records[${i}]${what}`);
		if (typeof r !== 'object' || r === null) throw bad(' must be an object.');
		const { key, deleted, data } = r as Json;
		if (!isBytes32(key)) throw bad('.key must be 32 bytes in base64url.');
		if (typeof deleted !== 'boolean') throw bad('.deleted must be true or false.');
		if (typeof data !== 'string' || !/^[A-Za-z0-9_-]+$/.test(data))
			throw bad('.data must be ciphertext in base64url.');
		return { key, deleted, data };
	});
}

/** All or nothing: either every record gets the next seqs in order, or nothing is stored. */
async function push(ctx: Context): Promise<Response> {
	authenticate(ctx); // before reading a large body…
	const body = await readJson(ctx.req, MAX_PUSH_BYTES);
	const { epoch, baseCursor } = body;
	if (typeof epoch !== 'string') throw apiError('bad_request', 'epoch must be a string.');
	if (!isCursor(baseCursor))
		throw apiError('bad_request', 'baseCursor must be a whole number, 0 or more.');
	const records = wireRecords(body);
	const { db, now } = ctx;
	const refusal = db
		.transaction((): Refusal | undefined => {
			const { profileId } = authenticate(ctx); // …and again, as it may be gone by now
			const h = historyOf(db, profileId);
			const broken = checkHistory(db, profileId, h, epoch, baseCursor);
			if (broken) return broken;
			const changed = db.query(
				'SELECT 1 FROM records WHERE profile_id = ? AND record_key = ? AND seq > ?'
			);
			if (records.some((r) => changed.get(profileId, r.key, baseCursor))) return 'stale';
			const put = db.query(
				`INSERT INTO records (profile_id, record_key, seq, deleted, ciphertext, updated_at)
				 VALUES (?, ?, ?, ?, ?, ?)
				 ON CONFLICT (profile_id, record_key) DO UPDATE SET
				   seq = excluded.seq, deleted = excluded.deleted,
				   ciphertext = excluded.ciphertext, updated_at = excluded.updated_at`
			);
			let seq = h.seq;
			for (const r of records) {
				const data = Buffer.from(r.data, 'base64url');
				put.run(profileId, r.key, ++seq, r.deleted ? 1 : 0, data, now());
			}
			db.run('UPDATE profiles SET seq = ? WHERE id = ?', [seq, profileId]);
			return undefined;
		})
		.immediate();
	if (refusal) throw refuse(refusal);
	return Response.json({ ok: true });
}

export const recordRoutes: readonly Route[] = [
	['GET', '/v1/pull', pull],
	['POST', '/v1/push', push]
];

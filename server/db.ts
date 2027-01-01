// The server's SQLite database (FR-144, DR-013). Everything in it is either
// ciphertext or one of the facts NFR-08 lists; never a title, a name or content.
import { Database } from 'bun:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * Schema steps, one per version (`PRAGMA user_version`). Append a step to
 * change the schema; never edit one that has been deployed.
 *
 * - `profiles.epoch` names one unbroken history of `seq`s. It changes when that
 *   history breaks (a restored backup), which is how a device finds out.
 * - `profiles.marker_floor` is the highest seq among deletion markers already
 *   expired: a cursor below it has missed a deletion it can no longer be told of.
 * - `revoked_tokens` outlives its profile so that a device learns *why* it was
 *   cut off (removed, or the profile was deleted). It holds only token hashes.
 */
const STEPS: readonly string[] = [
	`
	CREATE TABLE profiles (
		id TEXT PRIMARY KEY,
		recovery_hash TEXT NOT NULL,
		epoch TEXT NOT NULL,
		seq INTEGER NOT NULL DEFAULT 0,
		marker_floor INTEGER NOT NULL DEFAULT 0,
		created_at INTEGER NOT NULL
	) STRICT;

	CREATE TABLE devices (
		id TEXT PRIMARY KEY,
		profile_id TEXT NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
		token_hash TEXT NOT NULL UNIQUE,
		name TEXT NOT NULL,
		created_at INTEGER NOT NULL,
		last_seen_at INTEGER NOT NULL
	) STRICT;
	CREATE INDEX devices_by_profile ON devices (profile_id, created_at);

	CREATE TABLE revoked_tokens (
		token_hash TEXT PRIMARY KEY,
		reason TEXT NOT NULL CHECK (reason IN ('device_removed', 'profile_deleted')),
		revoked_at INTEGER NOT NULL
	) STRICT;

	CREATE TABLE records (
		profile_id TEXT NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
		record_key TEXT NOT NULL,
		seq INTEGER NOT NULL,
		deleted INTEGER NOT NULL CHECK (deleted IN (0, 1)),
		ciphertext BLOB NOT NULL,
		updated_at INTEGER NOT NULL,
		PRIMARY KEY (profile_id, record_key)
	) STRICT;
	CREATE UNIQUE INDEX records_by_seq ON records (profile_id, seq);
	`
];

function migrate(db: Database): void {
	const row = db.query<{ user_version: number }, []>('PRAGMA user_version').get();
	const version = row?.user_version ?? 0;
	if (version > STEPS.length)
		throw new Error(
			`the database is version ${version}, newer than this server (${STEPS.length}); update the server`
		);
	for (let v = version; v < STEPS.length; v++) {
		db.transaction(() => {
			db.run(STEPS[v] ?? '');
			db.run(`PRAGMA user_version = ${v + 1}`);
		}).immediate();
	}
}

export function openDatabase(path: string): Database {
	if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
	const db = new Database(path, { create: true, strict: true });
	try {
		// The admin CLI opens the same file while the server runs.
		db.run('PRAGMA busy_timeout = 5000');
		db.run('PRAGMA journal_mode = WAL');
		// FULL, not WAL's usual NORMAL: a device marks a record clean once its push is
		// acknowledged, so an acknowledged commit must survive a power cut.
		db.run('PRAGMA synchronous = FULL');
		db.run('PRAGMA foreign_keys = ON');
		migrate(db);
	} catch (error) {
		db.close();
		throw error;
	}
	return db;
}

/**
 * Close the database with everything in its main file. SQLite normally does that
 * itself on the last close, but not while Bun still holds cached statements, and
 * then a copy of the file alone would be missing the latest writes.
 */
export function closeDatabase(db: Database): void {
	db.run('PRAGMA wal_checkpoint(TRUNCATE)');
	db.close();
}

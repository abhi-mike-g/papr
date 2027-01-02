import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from './db';

let dir: string;
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'papr-sync-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const addProfile = (db: ReturnType<typeof openDatabase>, id: string) =>
	db.run('INSERT INTO profiles (id, recovery_hash, epoch, created_at) VALUES (?, ?, ?, ?)', [
		id,
		'r',
		'e',
		1
	]);

describe('openDatabase (FR-144)', () => {
	test('creates missing folders and the schema, and keeps data across a reopen', () => {
		const path = join(dir, 'a', 'b', 'sync.sqlite');
		const first = openDatabase(path);
		addProfile(first, 'p1');
		first.close();
		const again = openDatabase(path);
		expect(again.query('SELECT id FROM profiles').all()).toEqual([{ id: 'p1' }]);
		again.close();
	});

	// A pushed record is marked clean on the device once the server says ok. Losing
	// that commit to a power cut would lose the edit for every other device.
	test('an acknowledged commit survives a power cut: WAL with full sync', () => {
		const db = openDatabase(join(dir, 'sync.sqlite'));
		expect(db.query('PRAGMA journal_mode').get()).toEqual({ journal_mode: 'wal' });
		expect(db.query('PRAGMA synchronous').get()).toEqual({ synchronous: 2 });
		db.close();
	});

	test('deleting a profile deletes its devices and records', () => {
		const db = openDatabase(':memory:');
		addProfile(db, 'p1');
		db.run(
			"INSERT INTO devices (id, profile_id, token_hash, name, created_at, last_seen_at) VALUES ('d1', 'p1', 't', 'n', 1, 1)"
		);
		db.run(
			"INSERT INTO records (profile_id, record_key, seq, deleted, ciphertext, updated_at) VALUES ('p1', 'k', 1, 0, x'00', 1)"
		);
		db.run("DELETE FROM profiles WHERE id = 'p1'");
		expect(db.query('SELECT count(*) AS n FROM devices').get()).toEqual({ n: 0 });
		expect(db.query('SELECT count(*) AS n FROM records').get()).toEqual({ n: 0 });
	});

	test('refuses a database written by a newer server instead of guessing', () => {
		const path = join(dir, 'sync.sqlite');
		const db = openDatabase(path);
		db.run('PRAGMA user_version = 999');
		db.close();
		expect(() => openDatabase(path)).toThrow(/newer/);
	});
});

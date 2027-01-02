import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { b64, random32 } from './test-client';

// Run as one bundled file, as it should be deployed: started from its separate
// source files, Bun 1.3.7 hangs while loading them about once in 1,000 starts.
let built: string;
beforeAll(async () => {
	built = mkdtempSync(join(tmpdir(), 'papr-sync-build-'));
	const entrypoints = [join(import.meta.dir, 'main.ts')];
	expect((await Bun.build({ entrypoints, target: 'bun', outdir: built })).success).toBe(true);
});
afterAll(() => rmSync(built, { recursive: true, force: true }));

let dir: string;
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'papr-sync-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const spawn = (env: Record<string, string>) =>
	Bun.spawn(['bun', join(built, 'main.js')], {
		env: { ...process.env, DB_PATH: join(dir, 'sync.sqlite'), ...env },
		stdout: 'pipe',
		stderr: 'pipe'
	});

/** The address the server prints once it is ready. */
async function addressOf(proc: ReturnType<typeof spawn>): Promise<string> {
	const reader = proc.stdout.getReader();
	const { value } = await reader.read();
	reader.releaseLock();
	const url = /http:\/\/\S+/.exec(new TextDecoder().decode(value))?.[0];
	if (!url) throw new Error('the server printed no address');
	return url;
}

test('the real process serves over HTTP and stops cleanly on SIGTERM', async () => {
	const proc = spawn({ PORT: '0' });
	const url = await addressOf(proc);
	expect(url).toStartWith('http://127.0.0.1:');
	expect((await fetch(`${url}/v1/health`)).status).toBe(200);
	proc.kill('SIGTERM');
	expect(await proc.exited).toBe(0);
});

// SQLite keeps recent writes in a second file (-wal). Someone who stops the server
// and copies the database must get the data, not an empty file.
test('after a clean stop the database file alone holds everything', async () => {
	const proc = spawn({ PORT: '0' });
	const url = await addressOf(proc);
	const body = {
		profileId: random32(),
		recoveryHash: random32(),
		tokenHash: random32(),
		deviceName: b64('laptop')
	};
	const res = await fetch(`${url}/v1/profiles`, { method: 'POST', body: JSON.stringify(body) });
	expect(res.status).toBe(201);
	proc.kill('SIGTERM');
	expect(await proc.exited).toBe(0);

	const copy = join(dir, 'copy.sqlite');
	copyFileSync(join(dir, 'sync.sqlite'), copy);
	const db = new Database(copy);
	expect(db.query('SELECT id FROM profiles').all()).toEqual([{ id: body.profileId }]);
	db.close();
});

test('a bad setting stops startup with its name, not a stack trace', async () => {
	const proc = spawn({ PORT: 'abc' });
	expect(await proc.exited).toBe(1);
	const err = await new Response(proc.stderr).text();
	expect(err).toContain('PORT');
	expect(err).not.toContain('at loadConfig');
});

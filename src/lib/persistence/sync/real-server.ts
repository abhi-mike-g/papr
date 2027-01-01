// TEST-ONLY (imported by *.test.ts only, never by app code): the real sync server
// (server/, FR-144) as a child process, behind the same TestServer interface as
// the in-memory fake. "Encryption" here is plain JSON: S3 brings the real one.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PullPage, PullReply, Restart, SyncTransport } from './cycle';
import type { TestServer } from './test-harness';
import type { RecordState } from './types';

interface WireRecord {
	key: string;
	deleted: boolean;
	data: string;
}

const sha256 = (data: string | Buffer): string =>
	createHash('sha256').update(data).digest('base64url');

/** JSON with Blobs inlined; `absent` units survive as they are. */
async function encode(state: RecordState): Promise<WireRecord> {
	const fields: Record<string, unknown> = {};
	for (const [unit, f] of Object.entries(state.fields))
		fields[unit] =
			f.value instanceof Blob
				? {
						clock: f.clock,
						$blob: Buffer.from(await f.value.arrayBuffer()).toString('base64'),
						$type: f.value.type
					}
				: f;
	return {
		key: sha256(`${state.table}:${state.pk}`),
		deleted: state.deleted !== undefined,
		data: Buffer.from(JSON.stringify({ ...state, fields })).toString('base64url')
	};
}

function decode(record: WireRecord): RecordState {
	const state = JSON.parse(Buffer.from(record.data, 'base64url').toString('utf8'));
	for (const [unit, f] of Object.entries<Record<string, string>>(state.fields))
		if (typeof f.$blob === 'string')
			state.fields[unit] = {
				clock: f.clock,
				value: new Blob([Buffer.from(f.$blob, 'base64')], { type: f.$type })
			};
	return state as RecordState;
}

let bundle: string | undefined;
/** One bundled file, as deployed (Bun 1.3.7 can hang loading the separate sources). */
function serverBundle(): string {
	if (bundle === undefined) {
		const dir = mkdtempSync(join(tmpdir(), 'papr-sync-build-'));
		process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
		bundle = join(dir, 'server.js');
		const args = ['build', 'server/main.ts', '--target=bun', `--outfile=${bundle}`];
		execFileSync('bun', args, { stdio: 'pipe' });
	}
	return bundle;
}

export async function startRealServer(): Promise<TestServer> {
	const dir = mkdtempSync(join(tmpdir(), 'papr-sync-'));
	const dbPath = join(dir, 'sync.sqlite');
	let proc: ChildProcess;
	let url = '';
	let token = '';

	async function start(): Promise<void> {
		proc = spawn('bun', [serverBundle()], {
			env: { ...process.env, PORT: '0', DB_PATH: dbPath },
			stdio: ['ignore', 'pipe', 'inherit']
		});
		url = await new Promise<string>((resolve, reject) => {
			proc.once('exit', (code) => reject(new Error(`the sync server exited with ${code}`)));
			proc.stdout?.once('data', (out: Buffer) => {
				const found = /http:\/\/\S+/.exec(out.toString())?.[0];
				if (found) resolve(found);
				else reject(new Error(`no address in "${out}"`));
			});
		});
	}

	async function stop(): Promise<void> {
		const exited = new Promise((resolve) => proc.once('exit', resolve));
		proc.kill('SIGTERM');
		await exited;
	}

	async function request(method: string, path: string, body?: unknown) {
		const res = await fetch(url + path, {
			method,
			headers: { authorization: `Bearer ${token}` },
			body: body === undefined ? undefined : JSON.stringify(body)
		});
		const text = await res.text();
		const reply = text === '' ? undefined : JSON.parse(text);
		const code: string | undefined = reply?.error?.code;
		if (code !== undefined && !['stale', 'epoch_changed', 'cursor_expired'].includes(code))
			throw new Error(`${method} ${path}: ${code}: ${reply.error.message}`);
		return { reply, code };
	}

	async function createProfile(): Promise<void> {
		const secret = randomBytes(32);
		token = secret.toString('base64url');
		await request('POST', '/v1/profiles', {
			profileId: randomBytes(32).toString('base64url'),
			recoveryHash: sha256(randomBytes(32)),
			tokenHash: sha256(secret),
			deviceName: 'dGVzdA'
		});
	}

	const transport = (): SyncTransport => ({
		async pull(since, epoch): Promise<PullReply> {
			const query = epoch === undefined ? '' : `?since=${since}&epoch=${encodeURIComponent(epoch)}`;
			const { reply, code } = await request('GET', `/v1/pull${query}`);
			if (code) return { restart: code as Restart };
			return { ...reply, states: reply.records.map(decode) } as PullPage;
		},
		async push(states, baseCursor, epoch) {
			const records = await Promise.all(states.map(encode));
			const { code } = await request('POST', '/v1/push', { epoch, baseCursor, records });
			return code ? { ok: false, reason: code as 'stale' | Restart } : { ok: true };
		}
	});

	await start();
	await createProfile();
	return {
		transport,
		async wipe() {
			await request('DELETE', '/v1/profile');
			await createProfile();
		},
		async backup() {
			await stop();
			copyFileSync(dbPath, `${dbPath}.backup`);
			await start();
			return async () => {
				await stop();
				for (const log of ['-wal', '-shm']) rmSync(dbPath + log, { force: true });
				copyFileSync(`${dbPath}.backup`, dbPath);
				await start();
			};
		},
		// The server drops old markers itself from S2 piece 6 on; until then, by hand.
		expireDeletions() {
			const sql = `UPDATE profiles SET marker_floor = coalesce((SELECT max(seq) FROM records WHERE deleted = 1), 0);
				DELETE FROM records WHERE deleted = 1;`;
			const script = `new (require('bun:sqlite').Database)(process.argv[1]).exec(process.argv[2])`;
			execFileSync('bun', ['-e', script, dbPath, sql], { stdio: 'pipe' });
		},
		async records() {
			const states: RecordState[] = [];
			let since = 0;
			let epoch: string | undefined;
			for (;;) {
				const page = await transport().pull(since, epoch);
				if ('restart' in page) throw new Error(page.restart);
				states.push(...page.states);
				if (!page.more) return states;
				({ cursor: since, epoch } = page);
			}
		},
		async close() {
			await stop();
			rmSync(dir, { recursive: true, force: true });
		}
	};
}

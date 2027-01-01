// TEST-ONLY: an in-memory server plus the small client the server tests speak
// through. Requests go through the real app (routing, auth, SQLite), no sockets.
import { createApp } from './app';
import { loadConfig } from './config';
import { openDatabase } from './db';

/** 32 random bytes as the wire writes them: base64url, no padding. */
export const random32 = (): string =>
	Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');

/** What the client sends instead of a secret: SHA-256 of its 32 bytes. */
export const hashOf = (secret: string): string =>
	new Bun.CryptoHasher('sha256').update(Buffer.from(secret, 'base64url')).digest('base64url');

export const b64 = (text: string): string => Buffer.from(text).toString('base64url');

/** A record as `push` sends it; `data` is given as readable text. */
export const rec = (key: string, text: string, deleted = false) => ({
	key,
	deleted,
	data: b64(text)
});

/** A pulled page as `[key, text]` pairs, a deletion marked with a leading `-`. */
export const read = (res: Reply): [string, string][] =>
	res.body.records.map((r: { key: string; deleted: boolean; data: string }) => [
		(r.deleted ? '-' : '') + r.key,
		Buffer.from(r.data, 'base64url').toString()
	]);

export interface Reply {
	status: number;
	/** The parsed JSON body; undefined when there is none. */
	// eslint-disable-next-line @typescript-eslint/no-explicit-any -- test replies are asserted, not typed
	body: any;
	/** The error code, when the reply is an error. */
	code?: string;
}

export function testServer(env: Record<string, string> = {}) {
	const clock = { now: 1_000_000 };
	const db = openDatabase(':memory:');
	const deps = { config: loadConfig(env), db, now: () => clock.now };
	let app = createApp(deps);

	async function call(
		method: string,
		path: string,
		opts: { token?: string; body?: unknown } = {}
	): Promise<Reply> {
		const headers: Record<string, string> = {};
		if (opts.token !== undefined) headers.authorization = `Bearer ${opts.token}`;
		const body = opts.body === undefined ? undefined : JSON.stringify(opts.body);
		const res = await app.fetch(new Request(`http://sync.test${path}`, { method, headers, body }));
		const text = await res.text();
		const parsed = text === '' ? undefined : JSON.parse(text);
		return { status: res.status, body: parsed, code: parsed?.error?.code };
	}

	return {
		db,
		clock,
		call,
		/** Without an epoch: a download from the start. */
		pull(token: string, since?: number, epoch?: string) {
			const q = new URLSearchParams();
			if (since !== undefined) q.set('since', String(since));
			if (epoch !== undefined) q.set('epoch', epoch);
			return call('GET', `/v1/pull?${q}`, { token });
		},
		push(token: string, epoch: string, baseCursor: number, records: unknown[]) {
			return call('POST', '/v1/push', { token, body: { epoch, baseCursor, records } });
		},
		/** The same database under different settings, as after a restart. */
		restart(next: Record<string, string>) {
			app = createApp({ ...deps, config: loadConfig(next) });
		},
		/** A new profile with its first device. */
		async profile(name = 'laptop') {
			const secrets = { profileId: random32(), recoveryAuth: random32(), token: random32() };
			const body = {
				profileId: secrets.profileId,
				recoveryHash: hashOf(secrets.recoveryAuth),
				tokenHash: hashOf(secrets.token),
				deviceName: b64(name)
			};
			const res = await call('POST', '/v1/profiles', { body });
			return { ...secrets, body, res, deviceId: res.body?.deviceId as string };
		},
		/** A further device, registered by one that is already in the profile. */
		async device(byToken: string, name = 'desktop') {
			const token = random32();
			const body = { tokenHash: hashOf(token), deviceName: b64(name) };
			const res = await call('POST', '/v1/devices', { token: byToken, body });
			return { token, body, res, deviceId: res.body?.deviceId as string };
		}
	};
}

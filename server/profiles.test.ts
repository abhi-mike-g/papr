import { describe, expect, test } from 'bun:test';
import { createApp } from './app';
import { loadConfig } from './config';
import { openDatabase } from './db';
import { b64, hashOf, random32, testServer } from './test-client';

const count = (s: ReturnType<typeof testServer>, table: string) =>
	s.db.query<{ n: number }, []>(`SELECT count(*) AS n FROM ${table}`).get()?.n;

describe('creating a profile (FR-144)', () => {
	test('registers the first device, whose token then works', async () => {
		const s = testServer();
		const p = await s.profile();
		expect(p.res.status).toBe(201);
		const list = await s.call('GET', '/v1/devices', { token: p.token });
		expect(list.body.devices.map((d: { id: string }) => d.id)).toEqual([p.deviceId]);
	});

	test('the database never holds a token or the recovery secret', async () => {
		const s = testServer();
		const p = await s.profile();
		await s.call('GET', '/v1/devices', { token: p.token });
		const dump = s.db.serialize().toString('latin1');
		expect(dump).toContain(hashOf(p.token)); // the dump really is the data
		expect(dump).not.toContain(p.token);
		expect(dump).not.toContain(p.recoveryAuth);
	});

	// The reply can be lost after the commit; the device must be able to ask again.
	test('a repeated request gives the same device, not an error or a second one', async () => {
		const s = testServer();
		const p = await s.profile();
		const again = await s.call('POST', '/v1/profiles', { body: p.body });
		expect(again.status).toBe(200);
		expect(again.body).toEqual({ deviceId: p.deviceId });
		expect(count(s, 'devices')).toBe(1);
	});

	test('nobody can take over an existing profile id', async () => {
		const s = testServer();
		const p = await s.profile();
		for (const change of [
			{ tokenHash: hashOf(random32()) },
			{ recoveryHash: hashOf(random32()) }
		]) {
			const res = await s.call('POST', '/v1/profiles', { body: { ...p.body, ...change } });
			expect(res.status).toBe(409);
			expect(res.code).toBe('profile_exists');
		}
		expect(count(s, 'devices')).toBe(1);
	});
});

describe('closed to new profiles (FR-144)', () => {
	test('refuses a new one by name, while existing ones keep working', async () => {
		const s = testServer();
		const p = await s.profile();
		s.restart({ NEW_PROFILES: 'closed' });
		const refused = await s.profile();
		expect(refused.res.status).toBe(403);
		expect(refused.res.code).toBe('profiles_closed');
		expect(count(s, 'profiles')).toBe(1);

		expect((await s.call('GET', '/v1/devices', { token: p.token })).status).toBe(200);
		expect((await s.device(p.token)).res.status).toBe(201);
		expect((await s.call('POST', '/v1/profiles', { body: p.body })).status).toBe(200);
		const recovered = await s.call('POST', `/v1/profiles/${p.profileId}/recover`, {
			body: { recoveryAuth: p.recoveryAuth, tokenHash: hashOf(random32()), deviceName: b64('x') }
		});
		expect(recovered.status).toBe(201);
	});

	test('the setting is open by default and refuses anything else by name', () => {
		expect(loadConfig({}).newProfiles).toBe(true);
		expect(loadConfig({ NEW_PROFILES: 'open' }).newProfiles).toBe(true);
		expect(() => loadConfig({ NEW_PROFILES: 'no' })).toThrow(/NEW_PROFILES/);
	});
});

describe('recovery (FR-142, FR-144)', () => {
	const recover = (s: ReturnType<typeof testServer>, id: string, auth: string, token: string) =>
		s.call('POST', `/v1/profiles/${id}/recover`, {
			body: { recoveryAuth: auth, tokenHash: hashOf(token), deviceName: b64('new laptop') }
		});

	test('the recovery secret registers a new device, and a repeat is harmless', async () => {
		const s = testServer();
		const p = await s.profile();
		const token = random32();
		const first = await recover(s, p.profileId, p.recoveryAuth, token);
		expect(first.status).toBe(201);
		const again = await recover(s, p.profileId, p.recoveryAuth, token);
		expect(again.status).toBe(200);
		expect(again.body).toEqual(first.body);
		expect((await s.call('GET', '/v1/devices', { token })).body.devices).toHaveLength(2);
	});

	test('works after every device was removed', async () => {
		const s = testServer();
		const p = await s.profile();
		await s.call('DELETE', `/v1/devices/${p.deviceId}`, { token: p.token });
		expect((await recover(s, p.profileId, p.recoveryAuth, random32())).status).toBe(201);
	});

	test('a wrong secret and an unknown profile are refused by different names', async () => {
		const s = testServer();
		const p = await s.profile();
		const wrong = await recover(s, p.profileId, random32(), random32());
		expect([wrong.status, wrong.code]).toEqual([403, 'recovery_rejected']);
		const unknown = await recover(s, random32(), p.recoveryAuth, random32());
		expect([unknown.status, unknown.code]).toEqual([404, 'profile_not_found']);
		expect(count(s, 'devices')).toBe(1);
	});
});

describe('deleting a profile (FR-144)', () => {
	test('wipes it, and its other devices learn why', async () => {
		const s = testServer();
		const p = await s.profile();
		const other = await s.device(p.token);
		const bystander = await s.profile();
		expect((await s.call('DELETE', '/v1/profile', { token: p.token })).status).toBe(204);

		for (const token of [p.token, other.token]) {
			const res = await s.call('GET', '/v1/devices', { token });
			expect([res.status, res.code]).toEqual([401, 'profile_deleted']);
		}
		expect(count(s, 'profiles')).toBe(1);
		expect(count(s, 'devices')).toBe(1);
		expect((await s.call('GET', '/v1/devices', { token: bystander.token })).status).toBe(200);
	});

	test('the same phrase can start over, as a new history', async () => {
		const s = testServer();
		const epoch = () =>
			s.db.query<{ epoch: string }, []>('SELECT epoch FROM profiles').get()?.epoch;
		const p = await s.profile();
		const before = epoch();
		await s.call('DELETE', '/v1/profile', { token: p.token });
		const body = { ...p.body, tokenHash: hashOf(random32()) };
		expect((await s.call('POST', '/v1/profiles', { body })).status).toBe(201);
		expect(epoch()).not.toBe(before);
	});
});

describe('request bodies (FR-144)', () => {
	test('each malformed field is refused by name', async () => {
		const s = testServer();
		const good = (await s.profile()).body;
		const bad: [string, unknown][] = [
			['profileId', undefined],
			['profileId', 'short'],
			['profileId', `${good.profileId}=`],
			['profileId', `${good.profileId.slice(0, 42)}B`], // stray bits: a second spelling of one id
			['recoveryHash', 7],
			['tokenHash', { a: 1 }],
			['deviceName', ''],
			['deviceName', 'not base64!'],
			['deviceName', 'A'.repeat(1025)]
		];
		for (const [field, value] of bad) {
			const body = { ...good, profileId: random32(), [field]: value };
			const res = await s.call('POST', '/v1/profiles', { body });
			expect([field, res.status, res.code]).toEqual([field, 400, 'bad_request']);
			expect(res.body.error.message).toContain(field);
		}
		expect(count(s, 'profiles')).toBe(1);
	});

	const raw = (body: string | ReadableStream) => {
		const app = createApp({ config: loadConfig({}), db: openDatabase(':memory:'), now: () => 1 });
		return app.fetch(new Request('http://sync.test/v1/profiles', { method: 'POST', body }));
	};

	test.each(['', '{', '[]', '"x"', 'null'])('a body that is no JSON object: %p', async (body) => {
		expect((await raw(body)).status).toBe(400);
	});

	test('an oversized body is cut off while reading, even with no declared length', async () => {
		let sent = 0;
		const endless = new ReadableStream({
			pull(c) {
				sent++;
				c.enqueue(new Uint8Array(1024).fill(32));
			}
		});
		const res = await raw(endless);
		expect(res.status).toBe(413);
		expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
			'payload_too_large'
		);
		expect(sent).toBeLessThan(200);
	});
});

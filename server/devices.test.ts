import { describe, expect, test } from 'bun:test';
import { b64, hashOf, random32, testServer } from './test-client';

const MINUTE = 60_000;

describe('device tokens (FR-144)', () => {
	test('no token, a malformed one and an unknown one are all refused', async () => {
		const s = testServer();
		await s.profile();
		for (const token of [undefined, '', 'x', random32()]) {
			const res = await s.call('GET', '/v1/devices', { token });
			expect([res.status, res.code]).toEqual([401, 'unauthorized']);
		}
	});

	test('a token hash is not a token', async () => {
		const s = testServer();
		const p = await s.profile();
		expect((await s.call('GET', '/v1/devices', { token: hashOf(p.token) })).status).toBe(401);
	});
});

describe('the devices list (FR-144)', () => {
	test('shows this profile only, oldest first, and marks the asking device', async () => {
		const s = testServer();
		const p = await s.profile('laptop');
		await s.profile('someone else');
		s.clock.now += 10;
		const d = await s.device(p.token, 'desktop');
		const res = await s.call('GET', '/v1/devices', { token: d.token });
		expect(res.body.devices).toEqual([
			{
				id: p.deviceId,
				name: b64('laptop'),
				createdAt: 1_000_000,
				lastSeenAt: 1_000_000,
				current: false
			},
			{
				id: d.deviceId,
				name: b64('desktop'),
				createdAt: 1_000_010,
				lastSeenAt: 1_000_010,
				current: true
			}
		]);
	});

	test('last seen follows use, written at most every five minutes', async () => {
		const s = testServer();
		const p = await s.profile();
		const seen = async () =>
			(await s.call('GET', '/v1/devices', { token: p.token })).body.devices[0].lastSeenAt;
		s.clock.now += 4 * MINUTE;
		expect(await seen()).toBe(1_000_000);
		s.clock.now += MINUTE;
		expect(await seen()).toBe(1_000_000 + 5 * MINUTE);
	});
});

describe('adding a device (FR-143, FR-144)', () => {
	test('a linked device registers the new one; a repeat is harmless', async () => {
		const s = testServer();
		const p = await s.profile();
		const d = await s.device(p.token);
		expect(d.res.status).toBe(201);
		const again = await s.call('POST', '/v1/devices', { token: p.token, body: d.body });
		expect([again.status, again.body]).toEqual([200, { deviceId: d.deviceId }]);
		expect((await s.call('GET', '/v1/devices', { token: d.token })).body.devices).toHaveLength(2);
	});

	test('a token already used in another profile, or already removed, is refused', async () => {
		const s = testServer();
		const p = await s.profile();
		const q = await s.profile();
		const add = (tokenHash: string) =>
			s.call('POST', '/v1/devices', { token: p.token, body: { tokenHash, deviceName: b64('x') } });
		expect((await add(hashOf(q.token))).code).toBe('token_in_use');

		const d = await s.device(p.token);
		await s.call('DELETE', `/v1/devices/${d.deviceId}`, { token: p.token });
		expect((await add(hashOf(d.token))).code).toBe('token_in_use');
		expect((await s.call('GET', '/v1/devices', { token: d.token })).code).toBe('device_removed');
	});
});

describe('renaming and removing (FR-144)', () => {
	test('any device of the profile can rename one', async () => {
		const s = testServer();
		const p = await s.profile();
		const d = await s.device(p.token);
		const res = await s.call('PATCH', `/v1/devices/${p.deviceId}`, {
			token: d.token,
			body: { deviceName: b64('old laptop') }
		});
		expect(res.status).toBe(204);
		const list = await s.call('GET', '/v1/devices', { token: p.token });
		const names = new Map(
			list.body.devices.map((r: { id: string; name: string }) => [r.id, r.name])
		);
		expect(names.get(p.deviceId)).toBe(b64('old laptop'));
		expect(names.get(d.deviceId)).toBe(b64('desktop'));
	});

	test('a removed device is cut off by name; the others keep working', async () => {
		const s = testServer();
		const p = await s.profile();
		const d = await s.device(p.token);
		const res = await s.call('DELETE', `/v1/devices/${d.deviceId}`, { token: p.token });
		expect(res.status).toBe(204);
		const cut = await s.call('GET', '/v1/devices', { token: d.token });
		expect([cut.status, cut.code]).toEqual([401, 'device_removed']);
		expect((await s.call('GET', '/v1/devices', { token: p.token })).body.devices).toHaveLength(1);
	});

	test('a device can remove itself', async () => {
		const s = testServer();
		const p = await s.profile();
		const res = await s.call('DELETE', `/v1/devices/${p.deviceId}`, { token: p.token });
		expect(res.status).toBe(204);
		expect((await s.call('GET', '/v1/devices', { token: p.token })).code).toBe('device_removed');
	});

	test("another profile's device looks like one that does not exist", async () => {
		const s = testServer();
		const p = await s.profile();
		const q = await s.profile();
		const path = `/v1/devices/${q.deviceId}`;
		const body = { deviceName: b64('mine now') };
		expect((await s.call('PATCH', path, { token: p.token, body })).code).toBe('not_found');
		expect((await s.call('DELETE', path, { token: p.token })).code).toBe('not_found');
		const list = await s.call('GET', '/v1/devices', { token: q.token });
		expect(list.body.devices[0].name).toBe(b64('laptop'));
	});
});

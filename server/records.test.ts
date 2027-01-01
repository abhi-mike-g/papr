// The server half of the SyncTransport contract, clause by clause (FR-144; the
// contract is written out in src/lib/persistence/sync/cycle.ts).
import { beforeEach, describe, expect, test } from 'bun:test';
import { random32, read, rec, testServer } from './test-client';

let s: ReturnType<typeof testServer>;
let token: string;
let epoch: string;
const [A, B, C] = [random32(), random32(), random32()] as [string, string, string];

beforeEach(async () => {
	s = testServer();
	token = (await s.profile()).token;
	epoch = (await s.pull(token)).body.epoch;
});

const push = (base: number, ...records: unknown[]) => s.push(token, epoch, base, records);
const pull = (since: number) => s.pull(token, since, epoch);
const rows = () => s.db.query<{ n: number }, []>('SELECT count(*) AS n FROM records').get()?.n;

describe('push and pull (FR-144)', () => {
	test('a new profile is empty, at cursor 0', async () => {
		const res = await s.pull(token);
		expect(res.status).toBe(200);
		expect(res.body).toEqual({ epoch, records: [], cursor: 0, more: false });
	});

	test('a pull returns what was pushed, in batch order, deletions included', async () => {
		const res = await push(0, rec(B, 'b'), rec(A, 'a'), rec(C, 'c', true));
		expect([res.status, res.body]).toEqual([200, { ok: true }]);
		const page = await pull(0);
		expect(read(page)).toEqual([
			[B, 'b'],
			[A, 'a'],
			[`-${C}`, 'c']
		]);
		expect([page.body.cursor, page.body.more]).toEqual([3, false]);
	});

	test('only the latest state of a record is kept, at its new place in the order', async () => {
		await push(0, rec(A, 'old'), rec(B, 'b'));
		await push(2, rec(A, 'new'));
		expect(read(await pull(0))).toEqual([
			[B, 'b'],
			[A, 'new']
		]);
		expect(read(await pull(2))).toEqual([[A, 'new']]);
		expect(rows()).toBe(2);
	});

	test('a deletion replaces the record, and an edit can bring it back', async () => {
		await push(0, rec(A, 'text'));
		await push(1, rec(A, 'marker', true));
		expect(read(await pull(0))).toEqual([[`-${A}`, 'marker']]);
		await push(2, rec(A, 'restored'));
		expect(read(await pull(0))).toEqual([[A, 'restored']]);
	});

	test('nothing new: an empty page at the same cursor', async () => {
		await push(0, rec(A, 'a'));
		expect((await pull(1)).body).toEqual({ epoch, records: [], cursor: 1, more: false });
	});

	test('any bytes survive the round trip', async () => {
		const data = Buffer.from(Uint8Array.from({ length: 256 }, (_, i) => i)).toString('base64url');
		await push(0, { key: A, deleted: false, data });
		expect((await pull(0)).body.records).toEqual([{ key: A, deleted: false, data }]);
	});

	test('profiles never see each other, even under the same record key', async () => {
		const other = (await s.profile()).token;
		const theirs = (await s.pull(other)).body.epoch;
		await push(0, rec(A, 'mine'));
		expect((await s.push(other, theirs, 0, [rec(A, 'theirs')])).status).toBe(200);
		expect(read(await pull(0))).toEqual([[A, 'mine']]);
		expect(read(await s.pull(other, 0, theirs))).toEqual([[A, 'theirs']]);
	});

	test('both need a device token', async () => {
		expect((await s.call('GET', '/v1/pull')).code).toBe('unauthorized');
		expect((await s.call('POST', '/v1/push', { body: {} })).code).toBe('unauthorized');
	});
});

describe('stale pushes (FR-144)', () => {
	test('a record changed since the base refuses the whole batch and stores nothing', async () => {
		await push(0, rec(A, 'a1'));
		const before = (await pull(0)).body;
		const res = await push(0, rec(B, 'b'), rec(A, 'a2'), rec(C, 'c'));
		expect([res.status, res.code]).toEqual([409, 'stale']);
		expect((await pull(0)).body).toEqual(before);
	});

	test("a device's own earlier batch counts too", async () => {
		await push(0, rec(A, 'first'));
		expect((await push(0, rec(A, 'second'))).code).toBe('stale');
	});

	test('batches on one base that touch different records all go through', async () => {
		expect((await push(0, rec(A, 'a'))).status).toBe(200);
		expect((await push(0, rec(B, 'b'))).status).toBe(200);
		expect((await pull(0)).body.cursor).toBe(2);
	});

	test('a refused push leaves no gap: the next one continues the order', async () => {
		await push(0, rec(A, 'a'));
		await push(0, rec(A, 'x'), rec(B, 'b'));
		await push(1, rec(B, 'b'));
		expect((await pull(0)).body.cursor).toBe(2);
	});
});

describe('pages (FR-144)', () => {
	/** Every page from the start; checks the cursor rule on the way. */
	async function download(between?: (page: number) => Promise<unknown>) {
		const seen: [string, string][] = [];
		let cursor = 0;
		for (let page = 0; ; page++) {
			const res = await s.pull(token, cursor, page === 0 ? undefined : epoch);
			seen.push(...read(res));
			if (res.body.more) expect(res.body.cursor).toBeGreaterThan(cursor);
			cursor = res.body.cursor;
			if (!res.body.more) return { seen, pages: page + 1, cursor };
			await between?.(page);
		}
	}

	test('many records arrive in several pages, each exactly once and in order', async () => {
		const all = Array.from({ length: 450 }, (_, i) => rec(random32(), `r${i}`));
		await push(0, ...all.slice(0, 250));
		await push(0, ...all.slice(250));
		const { seen, pages, cursor } = await download();
		expect(seen.map(([, text]) => text)).toEqual(all.map((_, i) => `r${i}`));
		expect(pages).toBeGreaterThan(1);
		expect(cursor).toBe(450);
	});

	test('large records split into pages by size; one larger than a page still arrives', async () => {
		const big = 'x'.repeat(3 * 1024 * 1024);
		const huge = 'y'.repeat(6 * 1024 * 1024);
		for (const [key, text] of [
			[A, big],
			[B, huge],
			[C, big]
		] as const)
			await push(0, rec(key, text));
		const { seen, pages } = await download();
		expect(seen.map(([key, text]) => [key, text.length])).toEqual([
			[A, big.length],
			[B, huge.length],
			[C, big.length]
		]);
		expect(pages).toBe(3);
	});

	test('a record changed between two pages arrives with its latest state', async () => {
		const all = Array.from({ length: 250 }, (_, i) => rec(random32(), `r${i}`));
		await push(0, ...all);
		const [first, last] = [all[0], all[249]] as [(typeof all)[0], (typeof all)[0]];
		const { seen } = await download((page) =>
			page === 0 ? push(250, rec(first.key, 'first again'), rec(last.key, 'last again')) : push(0)
		);
		const latest = new Map(seen);
		expect(latest.size).toBe(250);
		expect(latest.get(first.key)).toBe('first again');
		expect(latest.get(last.key)).toBe('last again');
	});
});

describe('epoch changed: the history was reset (FR-144, FR-145)', () => {
	test('an epoch from another history is refused by pull and push, storing nothing', async () => {
		await push(0, rec(A, 'a'));
		const old = epoch.replace(/^./, (c) => (c === '0' ? '1' : '0'));
		for (const e of [old, 'from-some-other-server']) {
			const pulled = await s.pull(token, 1, e);
			expect([pulled.status, pulled.code]).toEqual([409, 'epoch_changed']);
			expect((await s.push(token, e, 1, [rec(B, 'b')])).code).toBe('epoch_changed');
		}
		expect(rows()).toBe(1);
	});

	// Restored without telling the server: one device is ahead of it. Every device
	// must hear about it, because each may hold records the backup has lost.
	test('a cursor ahead of the server gives the whole profile a new epoch', async () => {
		await push(0, rec(A, 'a'), rec(B, 'b'), rec(C, 'c'));
		s.db.run('DELETE FROM records WHERE seq > 1');
		s.db.run('UPDATE profiles SET seq = 1');
		expect((await pull(3)).code).toBe('epoch_changed');
		expect((await pull(1)).code).toBe('epoch_changed'); // a device that was not ahead
		const fresh = await s.pull(token);
		expect(fresh.body.epoch).not.toBe(epoch);
		expect(read(fresh)).toEqual([[A, 'a']]);
	});

	test('a push based ahead of the server is the same case', async () => {
		expect((await push(9, rec(A, 'a'))).code).toBe('epoch_changed');
		expect(rows()).toBe(0);
		expect((await s.pull(token)).body.epoch).not.toBe(epoch);
	});
});

describe('cursor expired: away longer than deletions are kept (FR-144, FR-145)', () => {
	/** As if the deletion at seq 2 had been dropped after its 90 days. */
	async function expireDeletion() {
		await push(0, rec(A, 'a'), rec(B, 'gone', true), rec(C, 'c'));
		s.db.run('DELETE FROM records WHERE seq = 2');
		s.db.run('UPDATE profiles SET marker_floor = 2');
	}

	test('a device that missed the deletion is told so, by pull and push', async () => {
		await expireDeletion();
		const res = await pull(1);
		expect([res.status, res.code]).toEqual([409, 'cursor_expired']);
		// B's deletion left no trace to compare with: storing this would revive it.
		expect((await push(1, rec(B, 'stale edit'))).code).toBe('cursor_expired');
		expect(rows()).toBe(2);
	});

	test('a device that had seen it carries on', async () => {
		await expireDeletion();
		expect(read(await pull(2))).toEqual([[C, 'c']]);
		expect((await push(3, rec(A, 'a2'))).status).toBe(200);
	});

	test('a device that last pulled an empty profile counts as away, not as new', async () => {
		await expireDeletion();
		expect((await pull(0)).code).toBe('cursor_expired');
	});

	test('a download from the start is never refused, even on pages below the gap', async () => {
		await expireDeletion();
		const first = await s.pull(token);
		expect(read(first)).toEqual([
			[A, 'a'],
			[C, 'c']
		]);
		expect((await s.pull(token, 1, first.body.epoch)).status).toBe(200);
	});

	test('…unless a deletion expires while it is under way', async () => {
		await expireDeletion();
		const started = (await s.pull(token)).body.epoch;
		s.db.run('UPDATE profiles SET marker_floor = 3');
		expect((await s.pull(token, 1, started)).code).toBe('cursor_expired');
	});

	// Mixing them up is the dangerous case: a reset server must never look like
	// "everything you have was deleted".
	test('a reset history wins over an expired cursor', async () => {
		await expireDeletion();
		s.db.run("UPDATE profiles SET epoch = '00000000-0000-4000-8000-000000000000'");
		expect((await pull(1)).code).toBe('epoch_changed');
	});
});

describe('malformed requests (FR-144)', () => {
	test.each(['-1', '1.5', 'abc', '', '9007199254740992'])('pull since=%p', async (since) => {
		const path = `/v1/pull?epoch=${epoch}&since=${since}`;
		expect((await s.call('GET', path, { token })).code).toBe('bad_request');
	});

	test('a cursor without its epoch means nothing', async () => {
		expect((await s.pull(token, 3)).code).toBe('bad_request');
	});

	test('each malformed push is refused by name and stores nothing', async () => {
		const ok = rec(A, 'a');
		const bad: [string, Record<string, unknown>][] = [
			['epoch', { epoch: 5 }],
			['epoch', { epoch: undefined }],
			['baseCursor', { baseCursor: -1 }],
			['baseCursor', { baseCursor: '0' }],
			['records', { records: {} }],
			['records[1]', { records: [ok, null] }],
			['records[1].key', { records: [ok, { ...ok, key: 'documents:42' }] }],
			['records[1].deleted', { records: [ok, { ...ok, deleted: 1 }] }],
			['records[1].data', { records: [ok, { ...ok, data: 'a b' }] }],
			['records[1].data', { records: [ok, { ...ok, data: '' }] }],
			['records', { records: Array(1001).fill(ok) }]
		];
		for (const [name, change] of bad) {
			const body = { epoch, baseCursor: 0, records: [ok], ...change };
			const res = await s.call('POST', '/v1/push', { token, body });
			expect([name, res.code]).toEqual([name, 'bad_request']);
			expect(res.body.error.message).toContain(name);
		}
		expect(rows()).toBe(0);
	});

	test('an oversized push is refused by name', async () => {
		const res = await push(0, rec(A, 'x'.repeat(13 * 1024 * 1024)));
		expect([res.status, res.code]).toEqual([413, 'payload_too_large']);
	});
});

// Push and pull cannot lose data (FR-141, FR-144, NFR-03): the ways a sync can go
// wrong halfway, each against the real server process. The letters are the owner's
// review list of 2027-01-02. two-device.real.test.ts covers the ordinary paths.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadDevice, type Device } from './test-harness';
import { startRealServer, type RealServer } from './real-server';
import type { PullReply, SyncTransport } from './cycle';
import type { RecordState } from './types';
import type { DocumentId, DocumentRecord, ProjectId } from '$lib/shared/types';

let server: RealServer;
let devices: Device[] = [];

beforeEach(async () => {
	server = await startRealServer();
});
afterEach(async () => {
	for (const d of devices) await d.dispose();
	devices = [];
	await server.close();
});

async function device(name: string): Promise<Device> {
	const d = await loadDevice(name);
	devices.push(d);
	return d;
}

const text = (t: string) => ({
	type: 'doc' as const,
	content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }]
});

const sync = (d: Device, over: Partial<SyncTransport> = {}) =>
	d.cycle.syncCycle({ ...server.transport(), ...over });

async function syncAll(...ds: Device[]): Promise<void> {
	for (const d of ds) await sync(d);
}

/** A book with `n` chapters on A; A has synced twice, so its cursor is at the head. */
async function book(n = 1) {
	const A = await device('A');
	const p = await A.projects.createProject({ name: 'Novel', type: 'book' });
	const chapters: DocumentRecord[] = [];
	for (let i = 0; i < n; i++)
		chapters.push(
			await A.documents.createDocument({
				projectId: p.id,
				title: `Chapter ${i}`,
				type: 'chapter',
				content: text(`chapter ${i}`)
			})
		);
	await syncAll(A, A);
	return { A, p, chapters, ch: chapters[0].id };
}

const contentOf = async (d: Device, id: DocumentId) => (await d.documents.getDocument(id))?.content;

/** The contents of every conflict copy on the device. */
const copiesOn = async (d: Device) =>
	(await d.db.documents.toArray())
		.filter((r) => r.metadata && 'conflictOf' in r.metadata)
		.map((r) => r.content);

const dirty = async (d: Device) =>
	(await d.db.syncMeta.where('dirty').equals(1).toArray()).map((m) => m.pk).sort();

/** Everything the device stores, sync bookkeeping included. */
const everything = async (d: Device): Promise<unknown> =>
	Object.fromEntries(
		await Promise.all(d.db.tables.map(async (t) => [t.name, await t.toArray()] as const))
	);

/** Only what the user made: every synced table. */
async function userData(d: Device): Promise<unknown> {
	const all = (await everything(d)) as Record<string, unknown>;
	return Object.fromEntries(
		Object.entries(all).filter(([t]) => t !== 'syncMeta' && t !== 'syncState')
	);
}

/** A push the server stores, whose reply never arrives. */
const replyLost: SyncTransport['push'] = async (...args) => {
	await server.transport().push(...args);
	throw new Error('connection lost');
};

describe('a. the server saved a push but its reply was lost', () => {
	it('a. typing on before the retry makes no conflict copy of your own earlier text', async () => {
		const { A, ch } = await book();
		const B = await device('B');
		await sync(B);
		await A.documents.saveContent(ch, text('first half'));
		await expect(sync(A, { push: replyLost })).rejects.toThrow('connection lost');

		await A.documents.saveContent(ch, text('first half, second half'));
		A.db.close(); // the tab was closed and opened again meanwhile
		await A.db.open();
		await syncAll(A, B, A);

		for (const d of [A, B]) {
			expect(await contentOf(d, ch)).toEqual(text('first half, second half'));
			expect(await copiesOn(d)).toEqual([]);
			expect(await dirty(d)).toEqual([]);
		}
	});

	it('a. the same for a document the server had never seen, over several lost replies', async () => {
		const { A, p } = await book();
		const doc = await A.documents.createDocument({
			projectId: p.id,
			title: 'New',
			type: 'chapter',
			content: text('1')
		});
		for (const t of ['2', '3', '4']) {
			await expect(sync(A, { push: replyLost })).rejects.toThrow('connection lost');
			await A.documents.saveContent(doc.id, text(t));
		}
		await syncAll(A, A);
		expect(await contentOf(A, doc.id)).toEqual(text('4'));
		expect(await copiesOn(A)).toEqual([]);
		expect((await server.records()).filter((s) => s.pk === doc.id)).toHaveLength(1);
	});

	it("a. another device's edit in between is still a real conflict, and is kept", async () => {
		const { A, ch } = await book();
		const B = await device('B');
		await sync(B);
		await A.documents.saveContent(ch, text('A, sent'));
		await expect(sync(A, { push: replyLost })).rejects.toThrow('connection lost');
		await sync(B);
		await B.documents.saveContent(ch, text('B, on top of it'));
		await sync(B);
		await A.documents.saveContent(ch, text('A, typed on'));

		await syncAll(A, B, A);

		for (const d of [A, B]) {
			expect(await contentOf(d, ch)).toEqual(text('A, typed on'));
			expect(await copiesOn(d)).toEqual([text('B, on top of it')]);
		}
	});
});

describe('b. a push fails partway', () => {
	it('b. an error on a later record of the batch: none of it is stored', async () => {
		const { A, chapters } = await book(5);
		for (const c of chapters) await A.documents.saveContent(c.id, text('edited'));
		const before = await server.records();
		const queued = await dirty(A);
		// The database itself fails on the fourth write of the batch.
		server.sql(`CREATE TABLE writes (n INTEGER);
			CREATE TRIGGER fail_late AFTER UPDATE ON records BEGIN
				INSERT INTO writes VALUES (1);
				SELECT RAISE(ABORT, 'disk error') WHERE (SELECT count(*) FROM writes) >= 4;
			END;`);

		await expect(sync(A)).rejects.toThrow(/internal/);

		expect(await server.records()).toEqual(before);
		expect(await dirty(A)).toEqual(queued);
		server.sql('DROP TRIGGER fail_late');
		await sync(A);
		expect(await dirty(A)).toEqual([]);
		const stored = (await server.records()).filter((s) => s.table === 'documents');
		expect(stored.map((s) => s.fields.content?.value)).toEqual(Array(5).fill(text('edited')));
	});

	it('b. the connection is cut halfway through the request: none of it is stored', async () => {
		const { A, chapters } = await book(5);
		const before = await server.records();
		for (const c of chapters) await A.documents.saveContent(c.id, text('edited'));
		const states = await A.local.listDirty();
		const epoch = (await A.local.getEpoch()) ?? '';
		await server.pushCutOff(states, await A.local.getCursor(), epoch);
		expect(await server.records()).toEqual(before);
		await sync(A);
		expect(await dirty(A)).toEqual([]);
	});

	it('b. the server is killed during a push: all of it or none of it, every time', async () => {
		const { A, chapters } = await book(20);
		const filler = 'x'.repeat(100_000); // large enough that the kill lands inside the push
		const outcomes = new Set<number>();
		for (let round = 0; round < 12; round++) {
			for (const c of chapters) await A.documents.saveContent(c.id, text(`${round} ${filler}`));
			const pushing = sync(A).catch(() => undefined);
			await new Promise((r) => setTimeout(r, round * 3));
			await server.crash();
			await pushing;
			const stored = (await server.records()).filter(
				(s) =>
					s.table === 'documents' && JSON.stringify(s.fields.content?.value).includes(`"${round} `)
			).length;
			expect([0, 20]).toContain(stored);
			outcomes.add(stored);
			await syncAll(A);
			expect(await dirty(A)).toEqual([]);
		}
		expect(await copiesOn(A)).toEqual([]);
		expect(outcomes).toContain(0); // some kills really did land before the commit
	}, 60_000);

	it('b. a push the server confirmed survives the server being killed right after', async () => {
		const { A, ch } = await book();
		await A.documents.saveContent(ch, text('confirmed'));
		await sync(A);
		await server.crash();
		const B = await device('B');
		await sync(B);
		expect(await contentOf(B, ch)).toEqual(text('confirmed'));
	});
});

describe('c. two devices push the same record at once', () => {
	it('c. one version wins on both, and the other is kept as a copy, ten times over', async () => {
		const { A, ch } = await book();
		const B = await device('B');
		await sync(B);
		for (let i = 0; i < 10; i++) {
			await A.documents.saveContent(ch, text(`A${i}`));
			await B.documents.saveContent(ch, text(`B${i}`));
			await Promise.all([sync(A), sync(B)]);
			await syncAll(A, B, A);
			for (const d of [A, B]) {
				const kept = [await contentOf(d, ch), ...(await copiesOn(d))];
				for (const t of [`A${i}`, `B${i}`])
					expect(kept.filter((k) => JSON.stringify(k) === JSON.stringify(text(t)))).toHaveLength(1);
				expect(await dirty(d)).toEqual([]);
			}
			expect(await userData(B)).toEqual(await userData(A));
		}
	}, 60_000);
});

describe('d. a push lands while another device is pulling page by page', () => {
	it('d. new and changed records between two pages all arrive', async () => {
		const { A, p, chapters } = await book(260); // more than one page of 200
		const B = await device('B');
		let pages = 0;
		let added: DocumentRecord | undefined;
		const res = await sync(B, {
			async pull(since, epoch): Promise<PullReply> {
				const page = await server.transport().pull(since, epoch);
				if (++pages === 1) {
					// On page one already, not yet delivered, deleted, and brand new.
					await A.documents.saveContent(chapters[0].id, text('changed after page one'));
					await A.documents.saveContent(chapters[255].id, text('changed before page two'));
					await A.documents.deleteDocument(chapters[1].id);
					added = await A.documents.createDocument({
						projectId: p.id,
						title: 'Added',
						type: 'chapter',
						content: text('added')
					});
					await sync(A);
				}
				return page;
			}
		});

		expect(pages).toBeGreaterThan(1);
		expect(res.rejected).toEqual([]);
		expect(await contentOf(B, chapters[0].id)).toEqual(text('changed after page one'));
		expect(await contentOf(B, chapters[255].id)).toEqual(text('changed before page two'));
		expect(await contentOf(B, added?.id as DocumentId)).toEqual(text('added'));
		expect(await B.documents.getDocument(chapters[1].id)).toBeUndefined();
		expect(await userData(B)).toEqual(await userData(A));
	}, 60_000);
});

describe('e. the user edits a document during a sync', () => {
	it('e. typed while the push is under way: still unsynced afterwards, then delivered', async () => {
		const { A, ch } = await book();
		await A.documents.saveContent(ch, text('sent'));
		let unsynced: string[] = [];
		let pushes = 0;
		await sync(A, {
			async push(...args) {
				if (++pushes > 1) {
					unsynced = await dirty(A); // the first push is settled by now
					throw new Error('went offline');
				}
				const reply = await server.transport().push(...args);
				await A.documents.saveContent(ch, text('typed during the push'));
				return reply;
			}
		}).catch(() => undefined);

		expect(unsynced).toEqual([ch]);
		expect(await dirty(A)).toEqual([ch]);
		expect(await contentOf(A, ch)).toEqual(text('typed during the push'));
		await sync(A);
		const B = await device('B');
		await sync(B);
		expect(await contentOf(B, ch)).toEqual(text('typed during the push'));
		expect(await copiesOn(A)).toEqual([]);
	});

	it('e. typed while a pull is under way: both versions survive', async () => {
		const { A, ch } = await book();
		const B = await device('B');
		await sync(B);
		await B.documents.saveContent(ch, text('from B'));
		await sync(B);
		await sync(A, {
			async pull(since, epoch) {
				const page = await server.transport().pull(since, epoch);
				if ('states' in page && page.states.length > 0)
					await A.documents.saveContent(ch, text('typed on A during the pull'));
				return page;
			}
		});
		await syncAll(B, A);
		for (const d of [A, B]) {
			expect(await contentOf(d, ch)).toEqual(text('typed on A during the pull'));
			expect(await copiesOn(d)).toEqual([text('from B')]);
		}
	});
});

describe('f. "the server was reset" arrives in the middle of a sync', () => {
	/** After the reset, this device alone refills the server: a new device gets it all. */
	async function expectIntact(d: Device, before: unknown) {
		expect(await userData(d)).toEqual(before);
		expect(await dirty(d)).toEqual([]);
		const fresh = await device('fresh');
		await sync(fresh);
		expect(await userData(fresh)).toEqual(before);
	}

	it('f. between the pull and the push', async () => {
		const { A, ch } = await book(3);
		await A.documents.saveContent(ch, text('unsynced'));
		const before = await userData(A);
		let reset = false;
		await sync(A, {
			async push(...args) {
				if (!reset) await server.wipe();
				reset = true;
				return server.transport().push(...args);
			}
		});
		await expectIntact(A, before);
	});

	it('f. between two batches of one push, the first already confirmed', async () => {
		const { A, chapters } = await book(230); // more than one batch of 200
		for (const c of chapters) await A.documents.saveContent(c.id, text('unsynced'));
		const before = await userData(A);
		let batches = 0;
		await sync(A, {
			async push(...args) {
				if (++batches === 2) await server.wipe();
				return server.transport().push(...args);
			}
		});
		expect(batches).toBeGreaterThan(2);
		await expectIntact(A, before);
	}, 60_000);

	it('f. between two pages of a pull', async () => {
		const { A, p, chapters } = await book(260);
		const B = await device('B');
		const mine = await B.documents.createDocument({
			projectId: p.id,
			title: 'Only on B',
			type: 'chapter',
			content: text('unsynced on B')
		});
		let pages = 0;
		await sync(B, {
			async pull(since, epoch) {
				if (++pages === 2) await server.wipe();
				return server.transport().pull(since, epoch);
			}
		});
		// B keeps the page it has and its own work; A still has the rest and refills it.
		expect(await contentOf(B, mine.id)).toEqual(text('unsynced on B'));
		await syncAll(A, B);
		expect(await userData(B)).toEqual(await userData(A));
		expect(await contentOf(A, mine.id)).toEqual(text('unsynced on B'));
		for (const c of chapters) expect(await contentOf(B, c.id)).toEqual(c.content);
	}, 60_000);
});

describe('g. replies the client cannot act on', () => {
	// "Away over 90 days" on the pull: two-device.test.ts, "away longer than deletions are kept".
	it('g. "away over 90 days" on the push: stops, nothing changed', async () => {
		const { A, chapters } = await book(3);
		const B = await device('B');
		await sync(B);
		await B.documents.saveContent(chapters[0].id, text('B, unsynced'));
		await A.documents.deleteDocument(chapters[1].id);
		await sync(A);
		const position = { cursor: await B.local.getCursor(), epoch: (await B.local.getEpoch()) ?? '' };
		await server.expireDeletions();
		const remote = await server.records();
		const before = await everything(B);

		const res = await sync(B, {
			// The deletion expired after B's pull found nothing new.
			pull: async () => ({ states: [], more: false, ...position }),
			async push(...args) {
				const reply = await server.transport().push(...args);
				expect(reply).toEqual({ ok: false, reason: 'cursor_expired' });
				return reply;
			}
		});

		expect(res).toMatchObject({ stopped: 'cursor_expired', pushed: 0, changed: [] });
		expect(await everything(B)).toEqual(before);
		expect(await dirty(B)).toEqual([chapters[0].id]);
		expect(await server.records()).toEqual(remote);
	});

	const unknown = [
		['a new kind of restart', { restart: 'moved_to_another_server' }],
		['an error object', { error: { code: 'quota_full' } }],
		['nothing', undefined],
		['a web page', '<!doctype html>']
	] as const;

	it.each(unknown)('g. pull answers with %s: a named error, nothing changed', async (_n, reply) => {
		const { A, ch } = await book();
		await A.documents.saveContent(ch, text('unsynced'));
		const before = await everything(A);
		const remote = await server.records();
		const pull = async () => reply as unknown as PullReply;
		await expect(sync(A, { pull })).rejects.toThrow(/sync pull/);
		expect(await everything(A)).toEqual(before);
		expect(await server.records()).toEqual(remote);
	});

	it.each([
		['a new refusal', { ok: false, reason: 'quota_full' }],
		['an error object', { error: { code: 'internal' } }],
		['something that only looks like yes', { ok: 'maybe' }],
		['nothing', undefined],
		['a web page', '<!doctype html>']
	])('g. push answers with %s: a named error, the work stays unsynced', async (_n, reply) => {
		const { A, ch } = await book();
		await A.documents.saveContent(ch, text('unsynced'));
		const before = await userData(A);
		const push = async () => reply as unknown as { ok: true };
		await expect(sync(A, { push })).rejects.toThrow(/sync push/);
		expect(await userData(A)).toEqual(before);
		expect(await dirty(A)).toEqual([ch]);
		await sync(A); // the next, healthy sync delivers it
		const stored = (await server.records()).find((s) => s.pk === ch);
		expect(stored?.fields.content?.value).toEqual(text('unsynced'));
	});
});

describe('h. who may read and write', () => {
	it("h. one profile can neither read nor overwrite another's records", async () => {
		const { A, p, ch } = await book(3);
		const before = await server.records();
		const stranger = await server.addProfile();
		expect(await stranger.records()).toEqual([]);

		// The stranger pushes the very same record ids, and tries this profile's epoch.
		const epoch = (await A.local.getEpoch()) ?? '';
		const forged: RecordState[] = before.map((s) => ({ ...s, fields: {} }));
		expect(await stranger.transport().push(forged, 99, epoch)).toMatchObject({ ok: false });
		const own = await stranger.transport().pull(0);
		if (!('epoch' in own)) throw new Error('the stranger has no epoch');
		expect(await stranger.transport().push(forged, 0, own.epoch)).toEqual({ ok: true });

		expect(await server.records()).toEqual(before);
		await sync(A);
		expect(await A.projects.getProject(p.id as ProjectId)).toMatchObject({ name: 'Novel' });
		expect(await contentOf(A, ch)).toEqual(text('chapter 0'));
	});

	it('h. a removed device is refused, even mid-sync, and keeps its local work', async () => {
		const { A, ch } = await book();
		const B = await device('B');
		const session = await server.addDevice();
		await B.cycle.syncCycle(session.transport());
		await B.documents.saveContent(ch, text('B, unsynced'));
		const before = await userData(B);
		const remote = await server.records();

		const inner = session.transport();
		const removedMidSync: SyncTransport = {
			pull: inner.pull,
			async push(...args) {
				await server.removeDevice(session.deviceId);
				return inner.push(...args);
			}
		};
		await expect(B.cycle.syncCycle(removedMidSync)).rejects.toThrow('device_removed');
		await expect(B.cycle.syncCycle(session.transport())).rejects.toThrow('device_removed');

		expect(await server.records()).toEqual(remote);
		expect(await userData(B)).toEqual(before);
		expect(await dirty(B)).toEqual([ch]);
		await sync(A); // the others carry on
	});
});

// syncCycle protocol rules (FR-140, FR-141): paging and the cursor, page
// validation (R18), deferred states (R13), stale pushes and maxRounds.
import { afterEach, describe, expect, it } from 'vitest';
import { formatHlc } from './hlc';
import { createFakeServer, loadDevice, type Device } from './test-harness';
import type { PullPage, PullReply, Restart, SyncTransport } from './cycle';
import type { FieldValue, Hlc, RecordState } from './types';
import type { AssetId, DocumentId, ProjectId } from '$lib/shared/types';

let devices: Device[] = [];
async function device(name: string): Promise<Device> {
	const d = await loadDevice(name);
	devices.push(d);
	return d;
}
afterEach(async () => {
	for (const d of devices) await d.dispose();
	devices = [];
});

let counter = 0;
const rc = (): Hlc => formatHlc(Date.now() + 60_000, counter++, 'remote');
const fv = (value: unknown, clock: Hlc): FieldValue => ({ value, clock });

function projectState(pk: string, name: string, clock = rc()): RecordState {
	const values = { name, type: 'book', folderId: null, tags: [], createdAt: 1, updatedAt: 1 };
	return {
		table: 'projects',
		pk,
		fields: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, fv(v, clock)]))
	};
}

/** An asset record whose blob is not on this device and not in the state: it defers. */
function assetState(pk: string, filename: string, clock = rc()): RecordState {
	const values = { projectId: 'p1', kind: 'image', filename, meta: {} };
	return {
		table: 'assets',
		pk,
		fields: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, fv(v, clock)]))
	};
}

type Scripted = (Omit<PullPage, 'epoch'> & { epoch?: string }) | { restart: Restart };

/**
 * Serves the given replies in order, then empty pages at the last cursor;
 * records requests. Pages belong to epoch 'e1' unless they say otherwise.
 * `pushReplies` are used up in order, then every push is accepted.
 */
function scripted(pages: Scripted[], pushReplies: ('stale' | Restart)[] = []) {
	const queue = [...pages];
	const refusals = [...pushReplies];
	let cursor = 0;
	const log = {
		pulls: [] as { since: number; epoch?: string }[],
		pushes: [] as { states: RecordState[]; base: number; epoch: string }[]
	};
	const transport: SyncTransport = {
		async pull(since, epoch): Promise<PullReply> {
			log.pulls.push({ since, epoch });
			const page = queue.shift() ?? { states: [], cursor, more: false };
			if ('restart' in page) return page;
			cursor = page.cursor;
			return { epoch: 'e1', ...page };
		},
		async push(states, base, epoch) {
			log.pushes.push({ states, base, epoch });
			const reason = refusals.shift();
			return reason ? { ok: false, reason } : { ok: true };
		}
	};
	return { transport, log };
}

/** Everything a device stores, sync bookkeeping included (the clock aside: reading ticks nothing). */
const everything = async (d: Device): Promise<unknown> =>
	Object.fromEntries(
		await Promise.all(d.db.tables.map(async (t) => [t.name, await t.toArray()] as const))
	);

const stored = async (d: Device): Promise<unknown> => (await d.db.syncState.get('deferred'))?.value;

describe('syncCycle (FR-140, FR-141)', () => {
	it('pulls every page and advances the cursor only by pulling', async () => {
		const writer = await device('W');
		const reader = await device('R');
		const server = createFakeServer(2);
		const p = await writer.projects.createProject({ name: 'P', type: 'book' });
		for (const title of ['a', 'b', 'c', 'd'])
			await writer.documents.createDocument({ projectId: p.id, title, type: 'chapter' });

		const first = await writer.cycle.syncCycle(server.transport());
		expect(first.pushed).toBe(5);
		// The push did not move the cursor: the server was empty when pulled.
		expect(await writer.local.getCursor()).toBe(0);

		const read = await reader.cycle.syncCycle(server.transport());
		expect(read.pulled).toBe(5); // three pages of two
		expect(await reader.local.getCursor()).toBe(5);
		expect(await reader.db.documents.count()).toBe(4);

		// The writer's next pull returns its own states; nothing changes.
		const echo = await writer.cycle.syncCycle(server.transport());
		expect(echo).toMatchObject({ pulled: 5, pushed: 0, changed: [] });
		expect(await writer.local.getCursor()).toBe(5);
	});

	it('rejects invalid states by name, applies the rest, and advances the cursor', async () => {
		const d = await device('D');
		const good = projectState('p-good', 'Good');
		const bad = [
			{ table: 'texCache', pk: 'x', fields: {} },
			{ table: 'projects', pk: '', fields: {} },
			{ table: 'projects', pk: 'p-null', fields: null },
			{ table: 'projects', pk: 'p-clock', fields: { name: fv('X', 'yesterday' as Hlc) } },
			{ table: 'projects', pk: 'p-nan', fields: { name: { value: 'X', clock: 42 } } },
			{ table: 'documents', pk: 'd-at', fields: {}, deleted: { at: 'soon', seen: {} } },
			{ table: 'documents', pk: 'd-seen', fields: {}, deleted: { at: rc(), seen: { title: '' } } }
		] as unknown as RecordState[];
		const { transport } = scripted([{ states: [...bad, good], cursor: 8, more: false }]);

		const res = await d.cycle.syncCycle(transport);

		expect(res.pulled).toBe(8);
		expect(res.rejected).toEqual([
			{ table: 'texCache', pk: 'x', reason: 'unknown table' },
			{ table: 'projects', pk: '', reason: 'missing primary key' },
			{ table: 'projects', pk: 'p-null', reason: 'malformed fields' },
			{ table: 'projects', pk: 'p-clock', reason: 'malformed clock: name' },
			{ table: 'projects', pk: 'p-nan', reason: 'malformed clock: name' },
			{ table: 'documents', pk: 'd-at', reason: 'malformed delete marker: at' },
			{ table: 'documents', pk: 'd-seen', reason: 'malformed delete marker: seen.title' }
		]);
		expect(await d.db.projects.get('p-good' as ProjectId)).toMatchObject({ name: 'Good' });
		expect(await d.db.projects.count()).toBe(1);
		expect(await d.local.getCursor()).toBe(8);
	});

	it('applies only the last state per record within a page', async () => {
		const d = await device('D');
		// The earlier state carries the higher clock: applying both would keep it.
		const newer = projectState('p1', 'First in page', rc());
		const older = projectState('p1', 'Last in page', formatHlc(1, 0, 'remote'));
		const { transport } = scripted([{ states: [newer, older], cursor: 2, more: false }]);

		await d.cycle.syncCycle(transport);

		expect((await d.db.projects.get('p1' as ProjectId))?.name).toBe('Last in page');
	});

	it('a deferred state never blocks the cursor and applies on a later cycle', async () => {
		const d = await device('D');
		const { transport } = scripted([
			{ states: [assetState('a1', 'old.png')], cursor: 3, more: false },
			{ states: [assetState('a1', 'new.png')], cursor: 4, more: false }
		]);

		const first = await d.cycle.syncCycle(transport);
		expect(first.deferred).toBe(1);
		expect(await d.local.getCursor()).toBe(3);
		expect(await d.db.assets.count()).toBe(0);

		// A newer deferred state for the same record replaces the stored one.
		const second = await d.cycle.syncCycle(transport);
		expect(second.deferred).toBe(1);
		expect(await d.local.getCursor()).toBe(4);
		await expect(stored(d)).resolves.toEqual([
			expect.objectContaining({ table: 'assets', pk: 'a1' })
		]);

		// Still no blob: still deferred, nothing new pulled.
		expect((await d.cycle.syncCycle(transport)).deferred).toBe(1);

		// The blob arrives (e.g. another device uploaded it): the next cycle applies it.
		d.opfs.set('assets/p1/a1', new Blob(['png']));
		const last = await d.cycle.syncCycle(transport);
		expect(last.deferred).toBe(0);
		expect(last.changed).toContainEqual({ table: 'assets', pk: 'a1' });
		expect(await d.db.assets.get('a1' as AssetId)).toMatchObject({ filename: 'new.png' });
		expect(await stored(d)).toBeUndefined();
	});

	it('a stored deferred state is dropped when a later page applies that record', async () => {
		const d = await device('D');
		const withBlob = assetState('a1', 'new.png');
		withBlob.fields.blob = fv(new Blob(['png']), rc());
		const { transport } = scripted([
			{ states: [assetState('a1', 'old.png')], cursor: 1, more: false },
			{ states: [withBlob], cursor: 2, more: false }
		]);
		expect((await d.cycle.syncCycle(transport)).deferred).toBe(1);

		const res = await d.cycle.syncCycle(transport);

		expect(res.deferred).toBe(0);
		expect(await stored(d)).toBeUndefined();
		expect(await d.db.assets.get('a1' as AssetId)).toMatchObject({ filename: 'new.png' });
	});

	it('pushes dirty records with the pulled cursor as base and clears them', async () => {
		const d = await device('D');
		await d.projects.createProject({ name: 'Mine', type: 'note' });
		const { transport, log } = scripted([{ states: [], cursor: 7, more: false }]);

		const res = await d.cycle.syncCycle(transport);

		expect(res.pushed).toBe(1);
		expect(log.pushes).toHaveLength(1);
		expect(log.pushes[0].base).toBe(7);
		expect(await d.local.listDirty()).toEqual([]);
	});

	it('rows deleted without capture never starve later pushes', { timeout: 60_000 }, async () => {
		const server = createFakeServer();
		const d = await device('D');
		const p = await d.projects.createProject({ name: 'Old book', type: 'book' });
		const ids: DocumentId[] = [];
		for (let i = 0; i < 210; i++)
			ids.push(
				(await d.documents.createDocument({ projectId: p.id, title: `c${i}`, type: 'chapter' })).id
			);
		await d.cycle.syncCycle(server.transport());
		await d.cycle.syncCycle(server.transport()); // pull own pushes: the cursor is at the head
		// More rows than one listDirty page vanish without capture (e.g. a tab still
		// running pre-sync code): their metas stay live, and dirty from edits.
		const { markRemoteApply } = await import('./capture');
		await d.db.transaction('rw', [d.db.documents, d.db.syncMeta, d.db.syncState], async (tx) => {
			markRemoteApply(tx);
			await d.db.documents.bulkDelete(ids);
		});
		for (const id of ids) await d.db.syncMeta.update(['documents', id], { dirty: 1 });
		// A later, ordinary edit ('projects' sorts after every 'documents' key).
		await d.projects.updateProject(p.id, { name: 'Renamed' });

		const res = await d.cycle.syncCycle(server.transport());

		const onServer = (table: string, pk: string) =>
			server.records().find((s) => s.table === table && s.pk === pk);
		expect(onServer('projects', p.id)?.fields.name?.value).toBe('Renamed');
		// The vanished rows went out as delete markers, so nothing stays dirty.
		for (const id of ids) expect(onServer('documents', id)?.deleted).toBeDefined();
		expect(res.pushed).toBe(211);
		expect(await d.db.syncMeta.where('dirty').equals(1).count()).toBe(0);
	});

	it('pushes every dirty record across several listDirty pages', { timeout: 60_000 }, async () => {
		const d = await device('D');
		const p = await d.projects.createProject({ name: 'Big', type: 'book' });
		for (let i = 0; i < 450; i++)
			await d.documents.createDocument({ projectId: p.id, title: `c${i}`, type: 'chapter' });
		const { transport, log } = scripted([]);

		const res = await d.cycle.syncCycle(transport);

		expect(res.pushed).toBe(451);
		expect(log.pushes.map((p) => p.states.length)).toEqual([200, 200, 51]);
		expect(new Set(log.pushes.flatMap((p) => p.states.map((s) => s.pk))).size).toBe(451);
	});

	it('stale pushes stop after maxRounds and stay dirty', async () => {
		const d = await device('D');
		await d.projects.createProject({ name: 'Mine', type: 'note' });
		const { transport, log } = scripted([], ['stale', 'stale', 'stale']);

		const res = await d.cycle.syncCycle(transport, { maxRounds: 3 });

		expect(res.pushed).toBe(0);
		expect(log.pulls).toHaveLength(3);
		expect(log.pushes).toHaveLength(3);
		expect(await d.local.listDirty()).toHaveLength(1);
	});

	it('a page whose states are not an array is an error and keeps the cursor', async () => {
		const d = await device('D');
		await d.local.setCursor(4);
		const { transport } = scripted([
			{ states: null, cursor: 9, more: false } as unknown as PullPage
		]);
		await expect(d.cycle.syncCycle(transport)).rejects.toThrow(/malformed page/);
		expect(await d.local.getCursor()).toBe(4);
	});

	it('a page that says "more" without advancing the cursor is an error', async () => {
		const d = await device('D');
		const { transport } = scripted([{ states: [], cursor: 0, more: true }]);
		await expect(d.cycle.syncCycle(transport)).rejects.toThrow(/cursor/);
	});
});

describe('server history: epochs and restarts (FR-144, FR-145)', () => {
	it('the first pull names no epoch; its epoch then goes with every pull and push', async () => {
		const d = await device('D');
		await d.projects.createProject({ name: 'Mine', type: 'note' });
		const { transport, log } = scripted([
			{ states: [projectState('p1', 'P1')], cursor: 1, more: true },
			{ states: [projectState('p2', 'P2')], cursor: 2, more: false }
		]);

		await d.cycle.syncCycle(transport);
		await d.cycle.syncCycle(transport);

		expect(log.pulls).toEqual([
			{ since: 0, epoch: undefined },
			{ since: 1, epoch: 'e1' },
			{ since: 2, epoch: 'e1' }
		]);
		expect(log.pushes.map((p) => [p.base, p.epoch])).toEqual([[2, 'e1']]);
	});

	it('a page without an epoch is an error: the cursor would belong to nothing', async () => {
		const d = await device('D');
		for (const epoch of ['', undefined, 7]) {
			const transport: SyncTransport = {
				pull: async () => ({ states: [], cursor: 3, more: false, epoch }) as unknown as PullPage,
				push: async () => ({ ok: true })
			};
			await expect(d.cycle.syncCycle(transport)).rejects.toThrow(/epoch/);
		}
		expect(await d.local.getCursor()).toBe(0);
	});

	it('epoch changed on pull: uploads everything again and downloads from the start', async () => {
		const d = await device('D');
		const gone = await d.projects.createProject({ name: 'Deleted', type: 'book' });
		const kept = await d.projects.createProject({ name: 'Kept', type: 'book' });
		await d.projects.deleteProject(gone.id);
		const { transport, log } = scripted([
			{ states: [], cursor: 7, more: false },
			{ restart: 'epoch_changed' },
			{ states: [projectState('p9', 'On the new server')], cursor: 1, more: false, epoch: 'e2' }
		]);
		await d.cycle.syncCycle(transport);
		expect(await d.local.listDirty()).toEqual([]);

		const res = await d.cycle.syncCycle(transport);

		expect(log.pulls.slice(1)).toEqual([
			{ since: 7, epoch: 'e1' },
			{ since: 0, epoch: undefined }
		]);
		const again = log.pushes[1];
		expect([again.base, again.epoch]).toEqual([1, 'e2']);
		// Deletions go up again too, or the reset server could revive what they deleted.
		expect(again.states.find((s) => s.pk === gone.id)?.deleted).toBeDefined();
		expect(again.states.find((s) => s.pk === kept.id)?.fields.name?.value).toBe('Kept');
		expect(res.stopped).toBeUndefined();
		expect(await d.db.projects.get('p9' as ProjectId)).toBeDefined();
		expect(await d.local.listDirty()).toEqual([]);
	});

	it('epoch changed on push: the same, and the push is made again', async () => {
		const d = await device('D');
		await d.projects.createProject({ name: 'Mine', type: 'note' });
		const { transport, log } = scripted(
			[
				{ states: [], cursor: 7, more: false },
				{ states: [], cursor: 0, more: false, epoch: 'e2' }
			],
			['epoch_changed']
		);

		const res = await d.cycle.syncCycle(transport);

		expect(log.pulls[1]).toEqual({ since: 0, epoch: undefined });
		expect(log.pushes.map((p) => [p.base, p.epoch])).toEqual([
			[7, 'e1'],
			[0, 'e2']
		]);
		expect(res.pushed).toBe(1);
	});

	it('a server that keeps changing its epoch cannot loop a cycle forever', async () => {
		const d = await device('D');
		await d.projects.createProject({ name: 'Mine', type: 'note' });
		const { transport, log } = scripted(Array(20).fill({ restart: 'epoch_changed' }));

		await d.cycle.syncCycle(transport, { maxRounds: 3 });

		expect(log.pulls).toHaveLength(3);
		expect(log.pushes).toEqual([]);
		expect(await d.local.listDirty()).toHaveLength(1);
	});

	it('cursor expired on pull: stops before changing anything at all', async () => {
		const d = await device('D');
		const { transport, log } = scripted([
			{ states: [assetState('a1', 'waiting.png')], cursor: 3, more: false },
			{ restart: 'cursor_expired' },
			{ restart: 'cursor_expired' }
		]);
		await d.cycle.syncCycle(transport);
		const p = await d.projects.createProject({ name: 'Unsynced', type: 'note' });
		// The deferred asset could apply now, but even that has to wait.
		d.opfs.set('assets/p1/a1', new Blob(['png']));
		const before = await everything(d);

		for (let i = 0; i < 2; i++) {
			const res = await d.cycle.syncCycle(transport);
			expect(res).toMatchObject({ stopped: 'cursor_expired', pulled: 0, pushed: 0, changed: [] });
			expect(res.deferred).toBe(1);
		}

		expect(await everything(d)).toEqual(before);
		expect(log.pushes).toEqual([]);
		expect((await d.local.listDirty()).map((s) => s.pk)).toEqual([p.id]);
	});

	it('cursor expired on push: stops, and the unsynced work stays queued', async () => {
		const d = await device('D');
		await d.projects.createProject({ name: 'Unsynced', type: 'note' });
		const { transport, log } = scripted([], ['cursor_expired']);

		const res = await d.cycle.syncCycle(transport);

		expect(res).toMatchObject({ stopped: 'cursor_expired', pushed: 0 });
		expect(log.pulls).toHaveLength(1);
		expect(await d.local.listDirty()).toHaveLength(1);
	});
});

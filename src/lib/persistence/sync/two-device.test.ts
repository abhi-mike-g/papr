// Multi-device convergence (FR-140, FR-141; design §5, §6.2, §7): two or three
// isolated devices (own IndexedDB database, own OPFS) sync through a server with
// the real repositories, capture, apply and syncCycle. The server is in memory
// here; two-device.real.test.ts runs this same file against the real one.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isSyncedSettingKey } from './fields';
import { loadDevice, suiteServer, type Device, type TestServer } from './test-harness';
import type { CycleResult, SyncTransport } from './cycle';
import type { SceneElement } from './scene-merge';
import type {
	ConflictOrigin,
	DocStatus,
	DocumentContent,
	DocumentId,
	DocumentRecord,
	DocumentType,
	ProjectType,
	TypesetEngine
} from '$lib/shared/types';

// Controlled wall clocks start an hour ahead, so they order after every setup write.
const T0 = Date.now() + 3_600_000;

let server: TestServer;
let devices: Device[] = [];

async function device(name: string): Promise<Device> {
	const d = await loadDevice(name);
	devices.push(d);
	return d;
}

beforeEach(async () => {
	server = await suiteServer.start();
});

afterEach(async () => {
	for (const d of devices) await d.dispose();
	devices = [];
	await server.close();
});

const sync = (d: Device): Promise<CycleResult> => d.cycle.syncCycle(server.transport());

async function syncAll(...ds: Device[]): Promise<void> {
	for (const d of ds) await sync(d);
}

/**
 * The server, but `meanwhile` (e.g. another device's sync) runs once between
 * this device's pull and its first push — two machines syncing at the same moment.
 */
function racing(meanwhile: () => Promise<unknown>): SyncTransport {
	const inner = server.transport();
	let raced = false;
	return {
		pull: (since, epoch) => inner.pull(since, epoch),
		async push(states, baseCursor, epoch) {
			if (!raced) {
				raced = true;
				await meanwhile();
			}
			return inner.push(states, baseCursor, epoch);
		}
	};
}

/** Pin a device's wall clock at T0 + offset. */
const at = (d: Device, offsetMs: number): void => d.setNow(() => T0 + offsetMs);

const pmDoc = (text: string) => ({
	type: 'doc' as const,
	content: [{ type: 'paragraph', content: [{ type: 'text', text }] }]
});

const el = (id: string, version = 1, versionNonce = 7): SceneElement => ({
	id,
	version,
	versionNonce
});
const sceneBlob = (elements: SceneElement[]) =>
	new Blob([JSON.stringify({ type: 'excalidraw', elements })], { type: 'application/json' });

function sceneOf(value: unknown): SceneElement[] {
	const v = value as { scene?: { elements?: SceneElement[] } } | undefined;
	return v?.scene?.elements ?? [];
}

async function sceneIds(d: Device, diagramId: string): Promise<string[]> {
	const state = await d.local.readRecordState('diagrams', diagramId);
	return sceneOf(state?.fields.scene?.value)
		.map((e) => e.id)
		.sort();
}

const byId = <T extends { id: string }>(rows: T[]): T[] =>
	[...rows].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

/**
 * Every synced table of a device, comparable across devices: device-local
 * diagram fields (sceneRef, thumbnail path, updatedAt) are left out; the scene
 * itself is compared by content, assets with their blob's bytes.
 */
async function syncedRows(d: Device) {
	const diagrams = [];
	for (const r of byId(await d.db.diagrams.toArray())) {
		const state = await d.local.readRecordState('diagrams', r.id);
		diagrams.push({ id: r.id, ownerRef: r.ownerRef, scene: state?.fields.scene?.value });
	}
	const assets = [];
	for (const r of byId(await d.db.assets.toArray()))
		assets.push({ ...r, bytes: (await d.opfs.get(r.blobRef)?.text()) ?? null });
	return {
		projects: byId(await d.db.projects.toArray()),
		documents: byId(await d.db.documents.toArray()),
		snapshots: byId(await d.db.snapshots.toArray()),
		folders: byId(await d.db.folders.toArray()),
		settings: (await d.db.settings.toArray())
			.filter((s) => isSyncedSettingKey(s.key))
			.sort((a, b) => (a.key < b.key ? -1 : 1)),
		diagrams,
		assets
	};
}

function originOf(metadata: unknown): ConflictOrigin | undefined {
	if (typeof metadata !== 'object' || metadata === null || !('conflictOf' in metadata))
		return undefined;
	return metadata.conflictOf as ConflictOrigin;
}

/** Book/typeset conflict copies of a document (sibling documents). */
async function copyDocs(d: Device, of: string): Promise<DocumentRecord[]> {
	return (await d.db.documents.toArray()).filter((r) => originOf(r.metadata)?.documentId === of);
}

/** Note conflict copies of a document (new note projects). */
async function copyProjects(d: Device, of: string) {
	return (await d.db.projects.toArray()).filter((r) => originOf(r.metadata)?.documentId === of);
}

async function countCopies(d: Device): Promise<number> {
	const docs = (await d.db.documents.toArray()).filter((r) => originOf(r.metadata));
	const projects = (await d.db.projects.toArray()).filter((r) => originOf(r.metadata));
	return docs.length + projects.length;
}

async function dirtyCount(d: Device): Promise<number> {
	return d.db.syncMeta.where('dirty').equals(1).count();
}

/** A on its own creates a book with three chapters; A then B sync. */
async function sharedBook() {
	const A = await device('A');
	const B = await device('B');
	const p = await A.projects.createProject({ name: 'Novel', type: 'book' });
	const chapters: DocumentRecord[] = [];
	for (const title of ['One', 'Two', 'Three'])
		chapters.push(
			await A.documents.createDocument({
				projectId: p.id,
				title,
				type: 'chapter',
				content: pmDoc(title)
			})
		);
	await syncAll(A, B);
	return { A, B, p, chapters };
}

describe('two devices converge (FR-140, FR-141)', () => {
	it('a second device receives everything', async () => {
		const A = await device('A');
		const B = await device('B');
		const p = await A.projects.createProject({ name: 'Novel', type: 'book', tags: ['draft'] });
		const chapters: DocumentRecord[] = [];
		for (const title of ['One', 'Two', 'Three'])
			chapters.push(
				await A.documents.createDocument({
					projectId: p.id,
					title,
					type: 'chapter',
					content: pmDoc(title)
				})
			);
		await A.snapshots.takeSnapshot(chapters[0].id, pmDoc('One'), 'first draft');
		const folder = await A.folders.createFolder('Fiction');
		await A.projects.updateProject(p.id, { folderId: folder.id });
		await A.settings.setSetting('theme', 'dark');
		await A.settings.setSetting('panes:workspace', { side: 240 });
		await A.settings.setSetting('latex.storeEndpoint', 'https://tex.example.test/');
		await A.assets.addAsset({
			projectId: p.id,
			kind: 'image',
			filename: 'map.png',
			blob: new Blob(['png bytes'], { type: 'image/png' })
		});
		const board = await A.projects.createProject({ name: 'Board', type: 'diagram' });
		await A.diagrams.saveScene({
			ownerRef: board.id,
			scene: sceneBlob([el('e1')]),
			thumbnail: new Blob(['<svg/>'], { type: 'image/svg+xml' })
		});

		const a = await sync(A);
		const b = await sync(B);

		expect(a.pushed).toBeGreaterThan(0);
		expect(b).toMatchObject({ pushed: 0, conflictCopies: [], deferred: 0, rejected: [] });
		const rows = await syncedRows(A);
		expect(rows.projects).toHaveLength(2);
		expect(rows.documents).toHaveLength(3);
		expect(rows.snapshots).toHaveLength(1);
		expect(rows.folders).toHaveLength(1);
		expect(rows.settings).toEqual([{ key: 'theme', value: 'dark' }]);
		expect(rows.assets).toEqual([
			expect.objectContaining({ filename: 'map.png', bytes: 'png bytes' })
		]);
		expect(rows.diagrams).toEqual([
			expect.objectContaining({ scene: { scene: expect.anything(), thumbnail: '<svg/>' } })
		]);
		expect(await syncedRows(B)).toEqual(rows);
		// Device-local settings stay on A.
		expect(await A.settings.getSetting('panes:workspace', null)).toEqual({ side: 240 });
		expect(await B.settings.getSetting('panes:workspace', null)).toBeNull();
		expect(await B.settings.getSetting('latex.storeEndpoint', null)).toBeNull();
		expect(await dirtyCount(A)).toBe(0);
		expect(await dirtyCount(B)).toBe(0);
	});

	it('edits on different fields both survive', async () => {
		const { A, B, chapters } = await sharedBook();
		const ch = chapters[1];
		await A.documents.updateDocument(ch.id, { title: 'Two, renamed' });
		await B.documents.updateDocument(ch.id, { status: 'drafting' });

		await syncAll(A, B, A);

		for (const d of [A, B])
			expect(await d.documents.getDocument(ch.id)).toMatchObject({
				title: 'Two, renamed',
				status: 'drafting'
			});
		expect(await syncedRows(B)).toEqual(await syncedRows(A));
		expect(await countCopies(A)).toBe(0);
	});

	interface Variant {
		label: string;
		type: ProjectType;
		docType: DocumentType;
		engine?: TypesetEngine;
		name: string;
		title: string;
		content: (text: string) => DocumentContent;
		copyName: string;
	}
	const variants: Variant[] = [
		{
			label: 'book chapter',
			type: 'book',
			docType: 'chapter',
			name: 'Novel',
			title: 'Chapter 3',
			content: pmDoc,
			copyName: 'Chapter 3 (conflict copy)'
		},
		{
			label: 'typst file',
			type: 'typst',
			docType: 'typeset-file',
			engine: 'typst',
			name: 'Paper',
			title: 'main.typ',
			content: (text) => `= ${text}`,
			copyName: 'main (conflict copy).typ'
		},
		{
			label: 'note',
			type: 'note',
			docType: 'note',
			name: 'Groceries',
			title: 'Groceries',
			content: pmDoc,
			copyName: 'Groceries (conflict copy)'
		}
	];

	it.each(variants)(
		'concurrent edits ($label) → exactly one conflict copy, on both devices',
		async (v) => {
			const A = await device('A');
			const B = await device('B');
			const p = await A.projects.createProject({ name: v.name, type: v.type });
			const doc = await A.documents.createDocument({
				projectId: p.id,
				title: v.title,
				type: v.docType,
				engine: v.engine,
				content: v.content('base')
			});
			await syncAll(A, B);
			at(A, 1_000);
			await A.documents.saveContent(doc.id, v.content('written on A'));
			at(B, 2_000);
			await B.documents.saveContent(doc.id, v.content('written on B'));

			await syncAll(A, B, A, B);

			for (const d of [A, B]) {
				// The newer edit stays in the original; the older one is the copy.
				expect((await d.documents.getDocument(doc.id))?.content).toEqual(v.content('written on B'));
				if (v.type === 'note') {
					const copies = await copyProjects(d, doc.id);
					expect(copies.map((c) => c.name)).toEqual([v.copyName]);
					const inside = await d.documents.listDocumentsByProject(copies[0].id);
					expect(inside.map((c) => c.content)).toEqual([v.content('written on A')]);
					expect(await copyDocs(d, doc.id)).toEqual([]);
				} else {
					const copies = await copyDocs(d, doc.id);
					expect(copies.map((c) => c.title)).toEqual([v.copyName]);
					expect(copies[0]).toMatchObject({
						projectId: p.id,
						parentId: null,
						content: v.content('written on A')
					});
					expect(await copyProjects(d, doc.id)).toEqual([]);
				}
			}
			expect(await syncedRows(B)).toEqual(await syncedRows(A));
		}
	);

	it("drawing edited on both machines keeps both sides' strokes", async () => {
		const A = await device('A');
		const B = await device('B');
		const board = await A.projects.createProject({ name: 'Board', type: 'diagram' });
		const rec = await A.diagrams.saveScene({ ownerRef: board.id, scene: sceneBlob([el('base')]) });
		await syncAll(A, B);
		at(A, 1_000);
		await A.diagrams.saveScene({
			id: rec.id,
			ownerRef: board.id,
			scene: sceneBlob([el('base'), el('x')])
		});
		at(B, 2_000);
		await B.diagrams.saveScene({
			id: rec.id,
			ownerRef: board.id,
			scene: sceneBlob([el('base'), el('y')])
		});

		await syncAll(A, B, A, B);

		for (const d of [A, B]) expect(await sceneIds(d, rec.id)).toEqual(['base', 'x', 'y']);
		expect(await syncedRows(B)).toEqual(await syncedRows(A));
		expect(await countCopies(A)).toBe(0);
		expect(await countCopies(B)).toBe(0);
	});

	it('a stroke deleted on one machine stays deleted on both', async () => {
		// papr's real stored form: the canvas serializes non-deleted elements only
		// (no isDeleted markers), saved through saveScene.
		const live = async (d: Device, id: string) => {
			const state = await d.local.readRecordState('diagrams', id);
			return sceneOf(state?.fields.scene?.value)
				.filter((e) => !e.isDeleted)
				.map((e) => e.id)
				.sort();
		};
		const A = await device('A');
		const B = await device('B');
		const board = await A.projects.createProject({ name: 'Board', type: 'diagram' });
		const rec = await A.diagrams.saveScene({
			ownerRef: board.id,
			scene: sceneBlob([el('x'), el('y')])
		});
		await syncAll(A, B);

		// A deletes x: its canvas simply omits it.
		at(A, 1_000);
		await A.diagrams.saveScene({ id: rec.id, ownerRef: board.id, scene: sceneBlob([el('y')]) });
		await syncAll(A, B, A);
		for (const d of [A, B]) expect(await live(d, rec.id)).toEqual(['y']);

		// B's canvas (loaded from the synced scene) saves its own edit, again
		// without the tombstone: x must not come back.
		at(B, 2_000);
		await B.diagrams.saveScene({
			id: rec.id,
			ownerRef: board.id,
			scene: sceneBlob([el('y', 2), el('z')])
		});
		await syncAll(B, A, B);

		for (const d of [A, B]) expect(await live(d, rec.id)).toEqual(['y', 'z']);
		expect(await syncedRows(B)).toEqual(await syncedRows(A));
	});

	it('delete vs edit: the edit restores the project', async () => {
		const { A, B, p, chapters } = await sharedBook();
		const [one, two, three] = chapters;
		await A.projects.deleteProject(p.id);
		await B.documents.saveContent(two.id, pmDoc('B kept writing'));

		await syncAll(A, B, A, B);

		for (const d of [A, B]) {
			expect(await d.projects.getProject(p.id)).toMatchObject({ name: 'Novel', type: 'book' });
			expect(await d.documents.getDocument(two.id)).toMatchObject({
				projectId: p.id,
				content: pmDoc('B kept writing')
			});
			expect(await d.documents.getDocument(one.id)).toBeUndefined();
			expect(await d.documents.getDocument(three.id)).toBeUndefined();
		}
		expect(await syncedRows(B)).toEqual(await syncedRows(A));
	});

	it('clock skew: an edit made after seeing a change wins even with a slow wall clock', async () => {
		const { A, B, chapters } = await sharedBook();
		const ch = chapters[0];
		B.setNow(() => Date.now() - 3_600_000);
		await A.documents.updateDocument(ch.id, { title: 'Title from A' });
		await syncAll(A, B);
		expect((await B.documents.getDocument(ch.id))?.title).toBe('Title from A');

		await B.documents.updateDocument(ch.id, { title: 'Title from B, an hour slow' });
		await syncAll(B, A);

		for (const d of [A, B])
			expect((await d.documents.getDocument(ch.id))?.title).toBe('Title from B, an hour slow');
	});

	it('rejoin after a long offline stretch loses nothing', { timeout: 60_000 }, async () => {
		const A = await device('A');
		const B = await device('B');
		const pa = await A.projects.createProject({ name: 'A book', type: 'book' });
		const pb = await B.projects.createProject({ name: 'B book', type: 'book' });
		await syncAll(A, B, A);
		const expected = new Map<string, { title: string; content: DocumentContent }>();

		// A keeps syncing while it writes.
		const aDocs: DocumentId[] = [];
		for (let i = 0; i < 60; i++) {
			const doc = await A.documents.createDocument({
				projectId: pa.id,
				title: `A${i}`,
				type: 'chapter',
				content: pmDoc(`A${i} first`)
			});
			aDocs.push(doc.id);
			expected.set(doc.id, { title: `A${i}`, content: pmDoc(`A${i} first`) });
			if (i % 10 === 9) await sync(A);
		}
		for (const [i, id] of aDocs.slice(0, 20).entries()) {
			await A.documents.saveContent(id, pmDoc(`A${i} second`));
			expected.set(id, { title: `A${i}`, content: pmDoc(`A${i} second`) });
			if (i % 5 === 4) await sync(A);
		}

		// B writes offline: more records than one push batch.
		const bDocs: DocumentId[] = [];
		for (let i = 0; i < 210; i++) {
			const doc = await B.documents.createDocument({
				projectId: pb.id,
				title: `B${i}`,
				type: 'chapter',
				content: pmDoc(`B${i} first`)
			});
			bDocs.push(doc.id);
			expected.set(doc.id, { title: `B${i}`, content: pmDoc(`B${i} first`) });
		}
		for (const [i, id] of bDocs.slice(0, 30).entries()) {
			await B.documents.saveContent(id, pmDoc(`B${i} second`));
			await B.documents.updateDocument(id, { title: `B${i} renamed` });
			expected.set(id, { title: `B${i} renamed`, content: pmDoc(`B${i} second`) });
		}

		await sync(A);
		const resumed = await sync(B);
		await sync(A);

		expect(resumed.pulled).toBeGreaterThan(50); // more than one page
		expect(resumed.pushed).toBeGreaterThan(200); // more than one batch
		for (const d of [A, B]) {
			for (const [id, e] of expected)
				expect(await d.documents.getDocument(id as DocumentId)).toMatchObject(e);
			expect(await countCopies(d)).toBe(0);
			expect(await dirtyCount(d)).toBe(0);
		}
		expect(await syncedRows(B)).toEqual(await syncedRows(A));
	});

	it('server wiped: re-upload converges without duplicates', async () => {
		const { A, B, p, chapters } = await sharedBook();
		await A.documents.deleteDocument(chapters[2].id);
		await A.assets.addAsset({
			projectId: p.id,
			kind: 'pdf',
			filename: 'source.pdf',
			blob: new Blob(['%PDF-1.7'], { type: 'application/pdf' })
		});
		await B.folders.createFolder('Shelf');
		await B.settings.setSetting('theme', 'dark');
		await syncAll(A, B, A);
		const before = await syncedRows(A);
		expect(await syncedRows(B)).toEqual(before);

		await server.wipe();
		await syncAll(A, B, A);

		for (const d of [A, B]) {
			expect(await syncedRows(d)).toEqual(before);
			expect(await countCopies(d)).toBe(0);
			expect(await dirtyCount(d)).toBe(0);
		}
		// One server record per record (and per delete marker), none twice.
		const keys = (await server.records()).map((s) => `${s.table}:${s.pk}`);
		expect(new Set(keys).size).toBe(keys.length);
	});

	it('server restored from a backup: what the backup lost comes back', async () => {
		const { A, B, p, chapters } = await sharedBook();
		const restore = await server.backup();
		const backedUp = await server.records();
		// After the backup, both devices push, and both know the server took it.
		await A.documents.saveContent(chapters[0].id, pmDoc('A after the backup'));
		await A.documents.deleteDocument(chapters[2].id);
		await sync(A);
		await B.documents.createDocument({
			projectId: p.id,
			title: 'B after the backup',
			type: 'chapter',
			content: pmDoc('new on B')
		});
		await syncAll(B, A, B);
		const before = (await syncedRows(A)).documents;
		expect((await syncedRows(B)).documents).toEqual(before);

		await restore();
		expect(await server.records()).toEqual(backedUp); // the server really went back
		await syncAll(A, B, A);

		const after = await syncedRows(A);
		expect(await syncedRows(B)).toEqual(after);
		for (const doc of before) expect(after.documents).toContainEqual(doc);
		expect(await A.documents.getDocument(chapters[2].id)).toBeUndefined();
		// The backup's older version of the edited chapter could be an edit nobody has
		// seen, so it is kept as a copy (R5): one, the same on both devices.
		expect((await copyDocs(A, chapters[0].id)).map((c) => c.content)).toEqual([pmDoc('One')]);
		expect(after.documents).toHaveLength(before.length + 1);
		for (const d of [A, B]) expect(await dirtyCount(d)).toBe(0);
		// A device that joins now gets it all from the server.
		const C = await device('C');
		await sync(C);
		expect(await syncedRows(C)).toEqual(after);
	});

	it('away longer than deletions are kept: stops, and changes nothing', async () => {
		const { A, B, p, chapters } = await sharedBook();
		await sync(B);
		// B goes away with unsynced work: an edit to a document A deletes, and a new one.
		await B.documents.saveContent(chapters[1].id, pmDoc('B, unsynced'));
		await B.documents.createDocument({ projectId: p.id, title: 'Only on B', type: 'chapter' });
		await A.documents.deleteDocument(chapters[1].id);
		await sync(A);
		await server.expireDeletions();
		const local = { rows: await syncedRows(B), dirty: await dirtyCount(B) };
		const remote = await server.records();

		for (let i = 0; i < 2; i++)
			expect(await sync(B)).toMatchObject({
				stopped: 'cursor_expired',
				pulled: 0,
				pushed: 0,
				changed: []
			});

		expect({ rows: await syncedRows(B), dirty: await dirtyCount(B) }).toEqual(local);
		expect(await server.records()).toEqual(remote);
	});

	it('a push whose reply is lost is neither lost nor duplicated', async () => {
		const { A, B, chapters } = await sharedBook();
		await A.documents.saveContent(chapters[0].id, pmDoc('sent, reply lost'));
		const inner = server.transport();
		const dropsReply: SyncTransport = {
			pull: (since, epoch) => inner.pull(since, epoch),
			async push(states, baseCursor, epoch) {
				await inner.push(states, baseCursor, epoch);
				throw new Error('connection lost');
			}
		};
		await expect(A.cycle.syncCycle(dropsReply)).rejects.toThrow('connection lost');

		await syncAll(A, B, A);

		for (const d of [A, B]) {
			expect((await d.documents.getDocument(chapters[0].id))?.content).toEqual(
				pmDoc('sent, reply lost')
			);
			expect(await countCopies(d)).toBe(0);
			expect(await dirtyCount(d)).toBe(0);
		}
	});

	it('stale push pulls then retries', async () => {
		const { A, B, chapters } = await sharedBook();
		const ch = chapters[0];
		await A.documents.updateDocument(ch.id, { title: 'A renamed it' });
		await B.documents.updateDocument(ch.id, { status: 'complete' });

		// B pushes between A's pull and A's push.
		let bPushed = 0;
		const race = racing(async () => (bPushed = (await sync(B)).pushed));
		let stale = 0;
		const counting: SyncTransport = {
			pull: race.pull,
			async push(states, baseCursor, epoch) {
				const res = await race.push(states, baseCursor, epoch);
				if (!res.ok) stale++;
				return res;
			}
		};
		const res = await A.cycle.syncCycle(counting);

		expect(bPushed).toBeGreaterThan(0);
		expect(stale).toBe(1);
		expect(res.pushed).toBeGreaterThan(0);
		await sync(B);
		for (const d of [A, B])
			expect(await d.documents.getDocument(ch.id)).toMatchObject({
				title: 'A renamed it',
				status: 'complete'
			});
		expect(await syncedRows(B)).toEqual(await syncedRows(A));
	});
});

/** mulberry32: a tiny seeded PRNG, so a failing sequence reproduces. */
function mulberry32(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** Every content `d` holds as an unpushed local edit (content clock ≠ contentBase). */
async function unpushedEdits(d: Device): Promise<{ id: string; content: unknown }[]> {
	const edits = [];
	for (const doc of await d.db.documents.toArray()) {
		const meta = await d.db.syncMeta.get(['documents', doc.id]);
		if (meta && meta.clocks.content !== meta.contentBase)
			edits.push({ id: doc.id, content: doc.content });
	}
	return edits;
}

/** Document `id`'s content on `d` and that of each of its conflict copies (sibling or note). */
async function keptContents(d: Device, id: string): Promise<unknown[]> {
	const noteCopies = new Set((await copyProjects(d, id)).map((p) => p.id as string));
	return (await d.db.documents.toArray())
		.filter(
			(r) => r.id === id || originOf(r.metadata)?.documentId === id || noteCopies.has(r.projectId)
		)
		.map((r) => r.content);
}

/**
 * syncCycle, then the per-cycle data-safety check (R20): every edit `d` had
 * not pushed before the cycle is still on `d`, as the document's content or
 * as the content of one of its conflict copies.
 */
async function checkedCycle(d: Device, transport: SyncTransport): Promise<CycleResult> {
	const before = await unpushedEdits(d);
	const res = await d.cycle.syncCycle(transport);
	for (const e of before)
		expect(await keptContents(d, e.id), `${d.name} kept its edit of ${e.id}`).toContainEqual(
			e.content
		);
	return res;
}

interface PreState {
	device: string;
	content: unknown;
	clock: string;
	base?: string;
}

describe('three devices (FR-140, FR-141)', () => {
	it('a losing edit two devices apply at once is kept as one copy', async () => {
		const A = await device('A');
		const B = await device('B');
		const C = await device('C');
		const p = await A.projects.createProject({ name: 'Novel', type: 'book' });
		const ch = await A.documents.createDocument({
			projectId: p.id,
			title: 'Chapter 1',
			type: 'chapter',
			content: pmDoc('base')
		});
		await syncAll(A, B, C);
		at(A, 1_000);
		await A.documents.saveContent(ch.id, pmDoc('written on A'));
		at(B, 2_000);
		await B.documents.saveContent(ch.id, pmDoc('written on B'));
		at(C, 3_000);
		await C.documents.saveContent(ch.id, pmDoc('written on C'));
		await sync(A);

		// C syncs while B is between its pull and its push: both keep A's losing edit.
		await B.cycle.syncCycle(racing(() => sync(C)));
		await syncAll(A, B, C, A, B, C);

		for (const d of [A, B, C]) {
			expect((await d.documents.getDocument(ch.id))?.content).toEqual(pmDoc('written on C'));
			const copies = (await copyDocs(d, ch.id)).map((c) => c.content);
			expect(copies).toHaveLength(2);
			expect(copies).toEqual(
				expect.arrayContaining([pmDoc('written on A'), pmDoc('written on B')])
			);
		}
		const rows = await syncedRows(A);
		expect(await syncedRows(B)).toEqual(rows);
		expect(await syncedRows(C)).toEqual(rows);
	});

	// Seeds whose runs include conflict copies, stale (racing) pushes and scene merges.
	it.each([7, 13, 31, 57])(
		'three devices converge in any order (seed %i)',
		{ timeout: 60_000 },
		async (seed) => {
			const rand = mulberry32(seed);
			const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)];
			const A = await device('A');
			const B = await device('B');
			const C = await device('C');
			const all = [A, B, C];
			// Distinct, skewed wall clocks that move forward with every operation.
			let wall = T0;
			const skew: Record<string, number> = { A: 0, B: -5_000, C: 2_000 };
			for (const d of all) d.setNow(() => wall + skew[d.name]);

			// The seed fixes the operations, their order and every choice (docs are picked
			// by a stable name, not by their random id). Record and device ids are still
			// random, so clock ties and conflict outcomes can differ between runs.
			const names = new Map<string, string>();
			const book = await A.projects.createProject({ name: 'Book', type: 'book' });
			for (const title of ['b0', 'b1', 'b2']) {
				const doc = await A.documents.createDocument({
					projectId: book.id,
					title,
					type: 'chapter',
					content: pmDoc(title)
				});
				names.set(doc.id, title);
			}
			const paper = await A.projects.createProject({ name: 'Paper', type: 'typst' });
			const main = await A.documents.createDocument({
				projectId: paper.id,
				title: 'main.typ',
				type: 'typeset-file',
				engine: 'typst',
				content: '= base'
			});
			names.set(main.id, 'main');
			const note = await A.projects.createProject({ name: 'Note', type: 'note' });
			const noteDoc = await A.documents.createDocument({
				projectId: note.id,
				title: 'Note',
				type: 'note',
				content: pmDoc('note')
			});
			names.set(noteDoc.id, 'note');
			const board = await A.projects.createProject({ name: 'Board', type: 'diagram' });
			const diagram = await A.diagrams.saveScene({
				ownerRef: board.id,
				scene: sceneBlob([el('base')])
			});
			const projects = [book, paper, note, board];
			await syncAll(A, B, C);

			const knownDocs = async (d: Device): Promise<DocumentRecord[]> => {
				const rows = (await d.db.documents.toArray()).filter((r) => names.has(r.id));
				return rows.sort((x, y) => (names.get(x.id)! < names.get(y.id)! ? -1 : 1));
			};
			const bookDocs = async (d: Device) =>
				(await knownDocs(d)).filter((r) => r.projectId === book.id);
			const statuses: DocStatus[] = ['todo', 'drafting', 'needs-edit', 'complete'];

			const ops: ((d: Device, n: number) => Promise<void>)[] = [
				async (d, n) => {
					const doc = pick(await knownDocs(d));
					const text = `${d.name}${n} ${names.get(doc.id)}`;
					await d.documents.saveContent(
						doc.id,
						typeof doc.content === 'string' ? `= ${text}` : pmDoc(text)
					);
				},
				async (d, n) => {
					const doc = pick(await knownDocs(d));
					await d.documents.updateDocument(doc.id, { title: `${names.get(doc.id)} ${d.name}${n}` });
				},
				async (d) => {
					const doc = pick(await knownDocs(d));
					await d.documents.updateDocument(doc.id, { status: pick(statuses) });
				},
				async (d, n) => {
					const parent = rand() < 0.5 ? null : pick(await bookDocs(d)).id;
					const doc = await d.documents.createDocument({
						projectId: book.id,
						parentId: parent,
						title: `new${n}`,
						type: 'chapter',
						content: pmDoc(`new${n} by ${d.name}`)
					});
					names.set(doc.id, `new${n}`);
				},
				async (d) => {
					const docs = await bookDocs(d);
					const doc = pick(docs);
					const parent = rand() < 0.4 ? null : pick(docs).id;
					try {
						await d.documents.moveDocument(book.id, doc.id, parent, Math.floor(rand() * 3));
					} catch {
						// a move into its own subtree is refused locally: no write
					}
				},
				async (d, n) => {
					await d.projects.updateProject(pick(projects).id, { name: `P ${d.name}${n}` });
				},
				async (d, n) => {
					const blob = await d.diagrams.getSceneBlob(diagram.id);
					const elements = blob
						? (JSON.parse(await blob.text()) as { elements: SceneElement[] }).elements
						: [];
					const edited =
						rand() < 0.5 && elements.length > 0
							? elements.map((e, i) =>
									i === 0 ? { ...e, version: e.version + 1, versionNonce: n } : e
								)
							: [...elements, el(`${d.name}${n}`)];
					await d.diagrams.saveScene({
						id: diagram.id,
						ownerRef: board.id,
						scene: sceneBlob(edited)
					});
				},
				async (d) => {
					const doc = pick(await knownDocs(d));
					await d.snapshots.takeSnapshot(doc.id, doc.content, null);
				},
				async (d) => {
					await d.settings.setSetting('theme', pick(['light', 'dark', 'sepia']));
				},
				async (d, n) => {
					const folders = await d.folders.listFolders();
					if (folders.length === 0 || rand() < 0.4) await d.folders.createFolder(`F${n}`);
					else await d.folders.renameFolder(pick(folders).id, `F${n} by ${d.name}`);
				}
			];

			/** A checked cycle; sometimes another device syncs (checked) between its pull and push. */
			const randomCycle = async () => {
				const d = pick(all);
				if (rand() >= 0.3) return void (await checkedCycle(d, server.transport()));
				const other = pick(all.filter((x) => x !== d));
				await checkedCycle(
					d,
					racing(() => checkedCycle(other, server.transport()))
				);
			};

			for (let n = 0; n < 30; n++) {
				wall += 1 + Math.floor(rand() * 1_000);
				await pick(ops)(pick(all), n);
				if (rand() < 0.4) await randomCycle();
			}

			// Before converging: every device's documents, with their content clocks.
			const pre = new Map<string, PreState[]>();
			for (const d of all) {
				for (const doc of await d.db.documents.toArray()) {
					const meta = await d.db.syncMeta.get(['documents', doc.id]);
					const list = pre.get(doc.id) ?? [];
					list.push({
						device: d.name,
						content: doc.content,
						clock: meta?.clocks.content ?? '',
						base: meta?.contentBase
					});
					pre.set(doc.id, list);
				}
			}

			let quiet = false;
			for (let round = 0; round < 12 && !quiet; round++) {
				quiet = true;
				for (const d of all) {
					wall += 10;
					const r = await checkedCycle(d, server.transport());
					if (r.pushed > 0 || r.changed.length > 0) quiet = false;
				}
			}
			expect(quiet).toBe(true);

			// (a) every synced table is equal on all three devices
			const rows = await syncedRows(A);
			expect(await syncedRows(B)).toEqual(rows);
			expect(await syncedRows(C)).toEqual(rows);
			for (const d of all) expect(await dirtyCount(d)).toBe(0);

			const final = new Map(rows.documents.map((r) => [r.id as string, r]));
			const copyContents = (of: string): unknown[] => {
				const noteCopies = new Set(
					rows.projects.filter((p) => originOf(p.metadata)?.documentId === of).map((p) => p.id)
				);
				return rows.documents
					.filter((r) => originOf(r.metadata)?.documentId === of || noteCopies.has(r.projectId))
					.map((r) => r.content);
			};
			for (const [id, seen] of pre) {
				// (b) the content with the highest clock anywhere is the final content
				const newest = seen.reduce((x, y) => (y.clock > x.clock ? y : x));
				expect(final.get(id)?.content, `doc ${id}`).toEqual(newest.content);
				// (c) every unpushed local edit is the final content or a copy of it
				for (const s of seen) {
					if (s.clock === s.base) continue;
					const kept = [final.get(id)?.content, ...copyContents(id)];
					expect(kept, `${s.device}'s edit of ${id}`).toContainEqual(s.content);
				}
			}
			// (d) one copy per (document, losing clock)
			const origins = [...rows.documents, ...rows.projects]
				.map((r) => originOf(r.metadata))
				.filter((o): o is ConflictOrigin => o !== undefined)
				.map((o) => `${o.documentId}@${o.clock}`);
			expect(new Set(origins).size).toBe(origins.length);
		}
	);
});

// Repo-boundary $state defense (the Phase 7 bug): repositories must accept a
// LIVE $state proxy and persist a plain deep copy — never depend on the call
// site remembering $state.snapshot().
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import { plain } from './snapshot.svelte';
import { createDocument, getDocument, saveContent, updateDocument } from './document-repo';
import { createProject, getProject, updateProject } from './project-repo';
import { takeSnapshot } from './snapshot-repo';
import { getSetting, setSetting } from './settings-repo';
import { stateProxy } from '../../tests/state-proxy.svelte';
import type { PmDocJson } from '$lib/shared/types';

beforeEach(async () => {
	await Promise.all(db.tables.map((t) => t.clear()));
});

const pm = (text: string): PmDocJson => ({
	type: 'doc',
	content: [{ type: 'paragraph', content: [{ type: 'text', text }] }]
});

describe('plain() (persistence/snapshot.svelte)', () => {
	it('deep-unwraps a live $state proxy into an equal plain copy', () => {
		const proxy = stateProxy({ nested: { list: [1, 2, 3] } });
		const copy = plain(proxy);
		expect(copy).toEqual({ nested: { list: [1, 2, 3] } });
		expect(copy).not.toBe(proxy);
		// The copy is structured-cloneable — the proxy is what IndexedDB rejects.
		expect(() => structuredClone(copy)).not.toThrow();
	});

	it('passes plain values through', () => {
		expect(plain('x')).toBe('x');
		expect(plain(null)).toBe(null);
		expect(plain(42)).toBe(42);
	});
});

describe('repositories accept proxied inputs (defense in depth)', () => {
	it('document create/update/saveContent with proxied content and metadata', async () => {
		const project = await createProject({ name: 'B', type: 'book' });
		const doc = await createDocument({
			projectId: project.id,
			title: 'ch1',
			type: 'chapter',
			content: stateProxy(pm('born proxied'))
		});
		expect((await getDocument(doc.id))?.content).toEqual(pm('born proxied'));

		await updateDocument(doc.id, {
			metadata: stateProxy({ corkboard: { x: 10, y: 20 } })
		});
		expect((await getDocument(doc.id))?.metadata).toEqual({ corkboard: { x: 10, y: 20 } });

		await saveContent(doc.id, stateProxy(pm('still proxied')));
		expect((await getDocument(doc.id))?.content).toEqual(pm('still proxied'));
	});

	it('project create/update with proxied metadata (labels — the Phase 7 case)', async () => {
		const labels = stateProxy([{ id: 'l1', name: 'POV', color: 'accent' }]);
		const project = await createProject({ name: 'B', type: 'book', metadata: { labels } });
		expect((await getProject(project.id))?.metadata['labels']).toEqual([
			{ id: 'l1', name: 'POV', color: 'accent' }
		]);

		await updateProject(project.id, { metadata: stateProxy({ labels: [] }) });
		expect((await getProject(project.id))?.metadata).toEqual({ labels: [] });
	});

	it('snapshot content and settings values can be proxied', async () => {
		const project = await createProject({ name: 'B', type: 'book' });
		const doc = await createDocument({ projectId: project.id, title: 'ch1', type: 'chapter' });
		const snap = await takeSnapshot(doc.id, stateProxy(pm('v1')));
		expect((await db.snapshots.get(snap.id))?.content).toEqual(pm('v1'));

		await setSetting('probe', stateProxy({ deep: ['a'] }));
		expect(await getSetting('probe', null)).toEqual({ deep: ['a'] });
	});
});

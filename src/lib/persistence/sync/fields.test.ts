import { describe, expect, it } from 'vitest';
import {
	EXTERNAL_UNITS,
	fromFieldValues,
	isSyncedSettingKey,
	primaryKeyOf,
	toFieldValues,
	unitsEqual
} from './fields';

const doc = {
	id: 'd1',
	projectId: 'p1',
	parentId: null,
	order: 3,
	title: 'Ch 1',
	type: 'chapter',
	content: { type: 'doc', content: [] },
	synopsis: 's',
	label: null,
	status: 'todo',
	metadata: { corkboard: { x: 1, y: 2 } }
};
const typesetFile = {
	id: 'd2',
	projectId: 'p2',
	parentId: 'd9',
	order: 0,
	title: 'main.typ',
	type: 'typeset-file',
	engine: 'typst',
	content: '#set page()',
	synopsis: '',
	label: null,
	status: 'todo'
};
const project = {
	id: 'p1',
	name: 'Book',
	type: 'book',
	folderId: null,
	tags: ['a'],
	createdAt: 1,
	updatedAt: 2,
	metadata: { labels: [{ id: 'l', name: 'L', color: 'marker' }], pageSetup: { size: 'A4' } }
};
const emptyProject = { ...project, id: 'p3', metadata: {} };

const samples: [string, unknown, string][] = [
	['projects', project, 'p1'],
	['projects', emptyProject, 'p3'],
	['documents', doc, 'd1'],
	['documents', typesetFile, 'd2'],
	['settings', { key: 'theme', value: 'dark' }, 'theme'],
	['folders', { id: 'f1', name: 'F', order: 2 }, 'f1'],
	[
		'snapshots',
		{ id: 's1', documentId: 'd1', content: { type: 'doc' }, createdAt: 5, label: null },
		's1'
	]
];

describe('field model', () => {
	it('round-trips every table', () => {
		for (const [table, rec, pk] of samples) {
			const t = table as Parameters<typeof toFieldValues>[0];
			expect(primaryKeyOf(t, rec)).toBe(pk);
			expect(fromFieldValues(t, pk, toFieldValues(t, rec))).toEqual(rec);
		}
		const asset = {
			id: 'a1',
			projectId: 'p1',
			kind: 'pdf',
			blobRef: 'assets/p1/a1',
			filename: 'x.pdf',
			meta: { pages: 2 }
		};
		expect(fromFieldValues('assets', 'a1', toFieldValues('assets', asset))).toEqual(asset);
		const diagram = { id: 'g1', ownerRef: 'p9', sceneRef: 'scene', thumbnail: 't', updatedAt: 1 };
		const out = fromFieldValues('diagrams', 'g1', toFieldValues('diagrams', diagram));
		expect(out).toMatchObject({ id: 'g1', ownerRef: 'p9', sceneRef: '', thumbnail: '' });
		expect(typeof out.updatedAt).toBe('number');
	});

	it('placement is one unit', () => {
		const u = toFieldValues('documents', { ...doc, parentId: null, order: 3 });
		expect(u.placement).toEqual({ parentId: null, order: 3 });
		expect('parentId' in u).toBe(false);
		expect('order' in u).toBe(false);
	});

	it('metadata splits per key', () => {
		const u = toFieldValues('projects', project);
		expect(u['metadata.labels']).toEqual(project.metadata.labels);
		expect(u['metadata.pageSetup']).toEqual(project.metadata.pageSetup);
		expect('metadata' in u).toBe(false);
	});

	it('omits undefined units and external units', () => {
		expect('engine' in toFieldValues('documents', doc)).toBe(false);
		expect(EXTERNAL_UNITS).toEqual({ diagrams: ['scene'], assets: ['blob'] });
		const out = fromFieldValues('diagrams', 'g1', { ownerRef: 'p', scene: 'x' });
		expect('scene' in out).toBe(false);
	});

	it('device-local settings are not synced', () => {
		expect(isSyncedSettingKey('latex.storeEndpoint')).toBe(false);
		expect(isSyncedSettingKey('panes:abc')).toBe(false);
		for (const k of ['theme', 'layout:abc', 'editor.fontSize', 'vim'])
			expect(isSyncedSettingKey(k)).toBe(true);
	});

	it('throws on malformed records and compares units', () => {
		expect(() => toFieldValues('documents', null)).toThrow();
		expect(() => toFieldValues('folders', { name: 'x' })).toThrow();
		expect(unitsEqual({ a: 1 }, { a: 1 })).toBe(true);
		expect(unitsEqual(1, 2)).toBe(false);
	});
});

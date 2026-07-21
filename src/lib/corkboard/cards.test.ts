// Card model (FR-070/071) + freeform position persistence (FR-072).
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '$lib/persistence/db';
import {
	createDocument,
	listDocumentsByProject,
	updateDocument
} from '$lib/persistence/document-repo';
import { createProject } from '$lib/persistence/project-repo';
import type { DocumentId, DocumentRecord } from '$lib/shared/types';
import { CARD_H, CARD_W, canvasSize, defaultPosition, manuscriptOrder, positionOf } from './cards';

beforeEach(async () => {
	await Promise.all(db.tables.map((t) => t.clear()));
});

function doc(
	id: string,
	parentId: string | null,
	order: number,
	metadata?: DocumentRecord['metadata']
): DocumentRecord {
	return {
		id: id as DocumentId,
		projectId: 'p1' as DocumentRecord['projectId'],
		parentId: parentId as DocumentId | null,
		order,
		title: id,
		type: 'chapter',
		content: '',
		synopsis: '',
		label: null,
		status: 'todo',
		...(metadata ? { metadata } : {})
	};
}

describe('manuscriptOrder (FR-071: cards in tree order)', () => {
	it('flattens the binder tree depth-first, siblings by order', () => {
		const docs = [
			doc('ch2', null, 1),
			doc('ch1', null, 0),
			doc('sc1', 'ch1', 0),
			doc('sc2', 'ch1', 1),
			doc('sc3', 'ch2', 0)
		];
		expect(manuscriptOrder(docs).map((d) => d.id)).toEqual(['ch1', 'sc1', 'sc2', 'ch2', 'sc3']);
	});
});

describe('freeform positions (FR-072)', () => {
	it('uses the stored metadata position when present, else a deterministic default', () => {
		expect(positionOf(doc('a', null, 0, { corkboard: { x: 300, y: 42 } }), 0)).toEqual({
			x: 300,
			y: 42
		});
		expect(positionOf(doc('a', null, 0), 3)).toEqual(defaultPosition(3));
		expect(defaultPosition(3)).toEqual(defaultPosition(3)); // deterministic
	});

	it('sizes the canvas to fit the farthest card plus margin', () => {
		const { width, height } = canvasSize([
			{ x: 0, y: 0 },
			{ x: 500, y: 700 }
		]);
		expect(width).toBeGreaterThanOrEqual(500 + CARD_W);
		expect(height).toBeGreaterThanOrEqual(700 + CARD_H);
	});

	it('persists through document-repo metadata and survives a re-read', async () => {
		const project = await createProject({ name: 'Book', type: 'book' });
		const record = await createDocument({ projectId: project.id, title: 'ch1', type: 'chapter' });

		await updateDocument(record.id, { metadata: { corkboard: { x: 144, y: 84 } } });

		const [reloaded] = await listDocumentsByProject(project.id);
		expect(positionOf(reloaded, 0)).toEqual({ x: 144, y: 84 });
	});
});

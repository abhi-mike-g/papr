// FR-035: the per-project layout choice persists like any other view state, and
// the NFR-06 size guard classifies documents honestly.
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '$lib/persistence/db';
import {
	DEFAULT_LAYOUT_VIEW,
	PAGINATE_CONFIRM_WORDS,
	PAGINATE_WARN_WORDS,
	estimateWords,
	layoutViewKey,
	loadLayoutView,
	paginateGuard,
	saveLayoutView
} from './layout-view';
import type { PmDocJson, ProjectId } from '$lib/shared/types';

const p1 = 'project-1' as ProjectId;
const p2 = 'project-2' as ProjectId;

beforeEach(async () => {
	await db.settings.clear();
});

describe('layout persistence (FR-035, INT-10)', () => {
	it('defaults to continuous — editing is the resting state', async () => {
		expect(DEFAULT_LAYOUT_VIEW).toBe('continuous');
		expect(await loadLayoutView(p1)).toBe('continuous');
	});

	it('remembers the choice per project', async () => {
		await saveLayoutView(p1, 'print');
		expect(await loadLayoutView(p1)).toBe('print');
		expect(await loadLayoutView(p2)).toBe('continuous');
		expect(layoutViewKey(p1)).not.toBe(layoutViewKey(p2));
	});

	it('round-trips back to continuous', async () => {
		await saveLayoutView(p1, 'print');
		await saveLayoutView(p1, 'continuous');
		expect(await loadLayoutView(p1)).toBe('continuous');
	});

	it('treats a stored junk value as continuous rather than a broken view', async () => {
		await db.settings.put({ key: layoutViewKey(p1), value: 'sideways' });
		expect(await loadLayoutView(p1)).toBe('continuous');
	});
});

describe('size guard (NFR-06)', () => {
	it('classifies by word count, never silently hanging', () => {
		expect(paginateGuard(0)).toBe('ok');
		expect(paginateGuard(PAGINATE_WARN_WORDS - 1)).toBe('ok');
		expect(paginateGuard(PAGINATE_WARN_WORDS)).toBe('slow');
		expect(paginateGuard(PAGINATE_CONFIRM_WORDS - 1)).toBe('slow');
		expect(paginateGuard(PAGINATE_CONFIRM_WORDS)).toBe('confirm');
	});
});

describe('estimateWords', () => {
	const doc: PmDocJson = {
		type: 'doc',
		content: [
			{ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Two words' }] },
			{
				type: 'paragraph',
				content: [
					{ type: 'text', text: 'three more words' },
					{ type: 'text', text: '   ' }
				]
			},
			{ type: 'codeBlock', attrs: { language: 'python', code: 'print(1)\nprint(2)' } },
			{ type: 'mathBlock', attrs: { latex: 'e = mc^2' } },
			{ type: 'excalidrawEmbed', attrs: { embedId: 'x' } }
		]
	};

	it('counts text and code-block source, ignoring whitespace-only nodes', () => {
		// 2 (heading) + 3 (paragraph) + 2 (code lines) = 7; atoms contribute none.
		expect(estimateWords(doc)).toBe(7);
	});

	it('handles an empty or absent document', () => {
		expect(estimateWords({ type: 'doc' })).toBe(0);
		expect(estimateWords(null)).toBe(0);
	});

	it('reaches the confirm threshold on a genuinely long document', () => {
		const long: PmDocJson = {
			type: 'doc',
			content: [{ type: 'paragraph', content: [{ type: 'text', text: 'w '.repeat(70_000) }] }]
		};
		expect(paginateGuard(estimateWords(long))).toBe('confirm');
	});
});

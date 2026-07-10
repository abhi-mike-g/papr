// FR-021: pane collapse state persists per project through the settings repo.
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '$lib/persistence/db';
import { DEFAULT_PANE_STATE, loadPaneState, paneStateKey, savePaneState } from './pane-state';
import type { ProjectId } from '$lib/shared/types';

const p1 = 'project-1' as ProjectId;
const p2 = 'project-2' as ProjectId;

beforeEach(async () => {
	await Promise.all(db.tables.map((t) => t.clear()));
});

describe('pane collapse persistence (FR-021, INT-02)', () => {
	it('defaults to both panes open when nothing is stored', async () => {
		expect(await loadPaneState(p1)).toEqual(DEFAULT_PANE_STATE);
		expect(DEFAULT_PANE_STATE).toEqual({ side: false, inspector: false });
	});

	it('round-trips a saved state', async () => {
		await savePaneState(p1, { side: true, inspector: false });
		expect(await loadPaneState(p1)).toEqual({ side: true, inspector: false });
		await savePaneState(p1, { side: true, inspector: true });
		expect(await loadPaneState(p1)).toEqual({ side: true, inspector: true });
	});

	it('is keyed per project — one project never leaks into another', async () => {
		await savePaneState(p1, { side: true, inspector: true });
		expect(await loadPaneState(p2)).toEqual(DEFAULT_PANE_STATE);
		expect(paneStateKey(p1)).not.toBe(paneStateKey(p2));
	});
});

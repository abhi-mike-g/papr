// FR-042/043 dock state: one shared source of truth for the draw-alongside
// pane — open/close, float preference, and the saved signal thumbnails watch.
import { beforeEach, describe, expect, it } from 'vitest';
import {
	closeDiagramDock,
	getDiagramDock,
	notifyDiagramSaved,
	openDiagramDock,
	setDiagramDockFloating
} from './dock.svelte';

const dock = getDiagramDock();

beforeEach(() => {
	closeDiagramDock();
	setDiagramDockFloating(false);
});

describe('diagram dock state (FR-042/043)', () => {
	it('opens on an embed id and closes back to null', () => {
		expect(dock.ownerRef).toBeNull();
		openDiagramDock('embed-9');
		expect(dock.ownerRef).toBe('embed-9');
		closeDiagramDock();
		expect(dock.ownerRef).toBeNull();
	});

	it('switching to another diagram just retargets the pane', () => {
		openDiagramDock('a');
		openDiagramDock('b');
		expect(dock.ownerRef).toBe('b');
	});

	it('float preference toggles and survives close/reopen (CMP-18)', () => {
		openDiagramDock('a');
		setDiagramDockFloating(true);
		expect(dock.floating).toBe(true);
		closeDiagramDock();
		openDiagramDock('a');
		expect(dock.floating).toBe(true);
	});

	it('saves bump the tick and name their owner (thumbnail refresh signal)', () => {
		const before = dock.savedTick;
		notifyDiagramSaved('embed-1');
		expect(dock.savedTick).toBe(before + 1);
		expect(dock.savedOwner).toBe('embed-1');
		notifyDiagramSaved('embed-2');
		expect(dock.savedTick).toBe(before + 2);
		expect(dock.savedOwner).toBe('embed-2');
	});
});

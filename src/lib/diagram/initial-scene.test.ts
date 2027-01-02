import { describe, expect, it } from 'vitest';
import { parseInitialData } from './initial-scene';

// The canvas load path (FR-045) over the STORED scene, which carries sync's
// minimal deletion tombstones (diagram-repo saveScene, FR-141). Excalidraw's
// restore() throws on a freedraw/line/arrow element without `points`, so a
// tombstone must never reach it; the canvas never re-serializes them anyway.
describe('parseInitialData', () => {
	it('drops deletion tombstones and keeps live elements as stored', () => {
		const live = { id: 'a', type: 'freedraw', version: 2, points: [[0, 0]] };
		const json = JSON.stringify({
			elements: [
				live,
				{ id: 's', type: 'freedraw', isDeleted: true, version: 3, versionNonce: 1, updated: 1 },
				{ id: 'l', type: 'line', isDeleted: true, version: 3, versionNonce: 1, updated: 1 }
			],
			appState: { viewBackgroundColor: '#ffffff' },
			files: { f1: { id: 'f1' } }
		});
		expect(parseInitialData(json)).toEqual({
			elements: [live],
			appState: { viewBackgroundColor: '#ffffff' },
			files: { f1: { id: 'f1' } }
		});
	});

	it('returns null for no scene or invalid JSON; tolerates missing parts', () => {
		expect(parseInitialData(null)).toBeNull();
		expect(parseInitialData('not json')).toBeNull();
		expect(parseInitialData('null')).toBeNull();
		expect(parseInitialData('{}')).toEqual({ elements: [], appState: {}, files: undefined });
	});
});

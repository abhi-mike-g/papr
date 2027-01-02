import { beforeEach, describe, expect, it, vi } from 'vitest';

// Standalone diagram export reads the STORED scene, which carries sync's
// deletion tombstones (FR-141): they must never reach Excalidraw's exporters
// (its SVG/PNG canvas size spans every element passed in, deleted or not).
const stored = { current: '' };
vi.mock('$lib/persistence/diagram-repo', () => ({
	getSceneBlobByOwner: vi.fn(async () => new Blob([stored.current]))
}));
vi.mock('$lib/persistence/fsa', () => ({ saveFileToDisk: vi.fn(async () => 'download') }));
const exportToSvg = vi.fn(async () => ({ outerHTML: '<svg/>' }));
const exportToBlob = vi.fn(async () => new Blob(['png']));
vi.mock('@excalidraw/excalidraw', () => ({ exportToSvg, exportToBlob }));

import { exportSceneAs } from './export-scene';
import type { ProjectRecord } from '$lib/shared/types';

const project = { id: 'p1', name: 'Board' } as ProjectRecord;

beforeEach(() => {
	exportToSvg.mockClear();
	exportToBlob.mockClear();
	stored.current = JSON.stringify({
		elements: [
			{ id: 'live', version: 1, versionNonce: 1 },
			{ id: 'gone', version: 2, versionNonce: 2, isDeleted: true }
		],
		appState: {}
	});
});

const idsPassed = (mock: typeof exportToSvg | typeof exportToBlob): string[] => {
	const [opts] = mock.mock.calls[0] as unknown as [{ elements: { id: string }[] }];
	return opts.elements.map((e) => e.id);
};

describe('exportSceneAs', () => {
	it('exports only the non-deleted elements of the stored scene (SVG)', async () => {
		await exportSceneAs(project, 'svg');
		expect(idsPassed(exportToSvg)).toEqual(['live']);
	});

	it('exports only the non-deleted elements of the stored scene (PNG)', async () => {
		await exportSceneAs(project, 'png');
		expect(idsPassed(exportToBlob)).toEqual(['live']);
	});
});

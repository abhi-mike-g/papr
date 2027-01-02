// The stored scene → Excalidraw initialData (FR-045). View-free and React-free
// (type imports only), so it is unit-testable without loading the island.
import type { ImportedDataState } from '@excalidraw/excalidraw/data/types';

/**
 * Parse stored .excalidraw JSON for the canvas; null when absent or invalid.
 * Deletion tombstones (`isDeleted`, kept minimal by diagram-repo saveScene for
 * sync, FR-141) are dropped: the canvas never draws or re-serializes them
 * (saveScene carries them forward from the stored scene), and Excalidraw's
 * restore() throws on a freedraw/line/arrow element without `points`.
 */
export function parseInitialData(json: string | null): ImportedDataState | null {
	if (!json) return null;
	try {
		const parsed: unknown = JSON.parse(json);
		if (parsed === null || typeof parsed !== 'object') return null;
		const scene = parsed as ImportedDataState;
		return {
			elements: (scene.elements ?? []).filter((e) => e.isDeleted !== true),
			appState: scene.appState ?? {},
			files: scene.files ?? undefined
		};
	} catch {
		return null;
	}
}

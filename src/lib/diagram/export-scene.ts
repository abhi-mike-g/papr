// Standalone diagram exports (FR-101 surface for diagram projects): the
// stored scene → SVG/PNG via Excalidraw's own export API (DR-004 — the
// package, never a fork), loaded lazily at export time (NFR-01).
import { getSceneBlobByOwner } from '$lib/persistence/diagram-repo';
import { saveFileToDisk } from '$lib/persistence/fsa';
import type { ProjectRecord } from '$lib/shared/types';

interface SceneJson {
	elements?: { isDeleted?: boolean }[];
	appState?: Record<string, unknown>;
	files?: Record<string, unknown>;
}

export async function exportSceneAs(
	project: ProjectRecord,
	format: 'svg' | 'png'
): Promise<'fsa' | 'download' | null> {
	const sceneBlob = await getSceneBlobByOwner(project.id);
	if (!sceneBlob) throw new Error('no scene saved for this diagram yet');
	const scene = JSON.parse(await sceneBlob.text()) as SceneJson;
	const excalidraw = await import('@excalidraw/excalidraw');
	const payload = {
		// The stored scene keeps sync's deletion tombstones (diagram-repo saveScene,
		// FR-141); Excalidraw sizes the export over every element it is given.
		elements: (scene.elements ?? []).filter((e) => e.isDeleted !== true) as never[],
		appState: { ...(scene.appState ?? {}), exportBackground: true } as never,
		files: (scene.files ?? null) as never
	};

	let blob: Blob;
	if (format === 'svg') {
		const svg = await excalidraw.exportToSvg(payload);
		blob = new Blob([svg.outerHTML], { type: 'image/svg+xml' });
	} else {
		blob = await excalidraw.exportToBlob({ ...payload, mimeType: 'image/png' });
	}
	return saveFileToDisk(blob, `${project.name || 'diagram'}.${format}`, [
		{
			description: format.toUpperCase(),
			accept: { [format === 'svg' ? 'image/svg+xml' : 'image/png']: [`.${format}`] }
		}
	]);
}

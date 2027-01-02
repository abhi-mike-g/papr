import type { Hlc } from './types';

export interface SceneElement {
	id: string;
	version: number;
	versionNonce: number;
	isDeleted?: boolean;
	[k: string]: unknown;
}
export interface SceneJson {
	elements: SceneElement[];
	appState?: Record<string, unknown>;
	files?: Record<string, unknown>;
	[k: string]: unknown;
}
/** The diagrams `scene` unit: the serialized scene (excalidraw-host serializeAsJSON) + its SVG thumbnail text. */
export interface SceneValue {
	scene: SceneJson;
	thumbnail: string | null;
}

/** Excalidraw's reconcile rule: higher version wins; on a tie the lower versionNonce wins. */
function pickElement(newer: SceneElement, older: SceneElement): SceneElement {
	if (newer.version !== older.version) return newer.version > older.version ? newer : older;
	return older.versionNonce < newer.versionNonce ? older : newer;
}

/** Deterministic, argument-order-independent "newer side" choice (ties broken by JSON). */
function aIsNewer(a: SceneValue, aClock: Hlc, b: SceneValue, bClock: Hlc): boolean {
	if (aClock !== bClock) return aClock > bClock;
	return JSON.stringify(a) >= JSON.stringify(b);
}

/**
 * Element-wise merge of two diagram scenes (FR-141). Pure: inputs are never mutated and
 * `@excalidraw/excalidraw` is never imported (NFR-01).
 */
export function mergeScenes(a: SceneValue, aClock: Hlc, b: SceneValue, bClock: Hlc): SceneValue {
	const [newer, older] = aIsNewer(a, aClock, b, bClock) ? [a, b] : [b, a];

	const olderById = new Map(older.scene.elements.map((e) => [e.id, e]));
	const newerIds = new Set(newer.scene.elements.map((e) => e.id));
	const elements: SceneElement[] = newer.scene.elements.map((e) => {
		const other = olderById.get(e.id);
		return other ? pickElement(e, other) : e;
	});
	for (const e of older.scene.elements) if (!newerIds.has(e.id)) elements.push(e);

	const scene: SceneJson = { ...newer.scene, elements };
	if (a.scene.files || b.scene.files) {
		scene.files = { ...older.scene.files, ...newer.scene.files };
	}
	return structuredClone({ scene, thumbnail: newer.thumbnail });
}

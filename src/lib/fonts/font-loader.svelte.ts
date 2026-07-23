// Runtime font loading (FR-034/FR-121, NFR-01 + FR-130). Loads a bundled
// non-core font's self-hosted @font-face CSS once, on first use. Core fonts
// (app.css) and system fonts need no fetch → treated as always ready. An
// offline/uncached load failure is swallowed: the stack's category fallback
// renders (never a broken render or an error, FR-130). The loaded set is
// reactive so the picker can re-render an option in its own face once ready.
import { FONT_LOADERS } from './loaders';
import { fontById, isCoreFont } from './catalog';

const loaded = $state(new Set<string>());
// Non-reactive in-flight dedup cache (intentionally a plain Map — nothing reads
// it reactively; only `loaded` drives UI).
// eslint-disable-next-line svelte/prefer-svelte-reactivity
const inflight = new Map<string, Promise<void>>();

/** True when the font needs no lazy fetch (system/core/unknown) or is loaded. */
export function isFontReady(id: string): boolean {
	const entry = fontById(id);
	if (!entry || entry.source === 'system' || isCoreFont(id)) return true;
	return loaded.has(id);
}

/** Fetch + inject the font's CSS once. Resolves when ready (or on a swallowed
 *  offline miss). No-op for system/core fonts. */
export function loadFont(id: string): Promise<void> {
	const entry = fontById(id);
	if (!entry || entry.source === 'system' || isCoreFont(id) || loaded.has(id)) {
		return Promise.resolve();
	}
	const existing = inflight.get(id);
	if (existing) return existing;
	const loader = FONT_LOADERS[id];
	if (!loader) return Promise.resolve();
	const promise = loader()
		.then(
			() => {
				loaded.add(id);
			},
			() => {
				// Offline/uncached: leave it unloaded; the stack falls back (FR-130).
			}
		)
		.finally(() => inflight.delete(id));
	inflight.set(id, promise);
	return promise;
}

/** The reactive set of loaded font ids (for in-face previews). */
export function getLoadedFonts(): ReadonlySet<string> {
	return loaded;
}

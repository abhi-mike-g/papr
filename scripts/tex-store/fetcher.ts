// FR-057 fetcher: pulls the recorded closure out of a TeX Live source — a
// local texmf-dist tree (an install-tl/tlnet checkout on the build machine).
// kpathsea requests carry only a bare filename + format code, so resolution
// is: index the tree by basename once, then pick the format-appropriate
// candidate (deterministically) per request. Unresolved requests are
// reported, never silently dropped — a store with holes must be a conscious
// decision.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { RecordedRequest } from './recorder';

export interface TexmfIndex {
	/** basename → absolute paths (sorted for determinism). */
	byName: Map<string, string[]>;
}

/** Directory fragments that make a path the right home for a format code. */
const FORMAT_DIR_HINTS: Record<string, string> = {
	'3': '/fonts/tfm/',
	'11': '/fonts/map/',
	'20': '/fonts/ofm/',
	'26': '/tex/',
	'32': '/fonts/type1/',
	'33': '/fonts/vf/',
	'36': '/fonts/truetype/',
	'44': '/fonts/enc/',
	'47': '/fonts/opentype/'
};

export function indexTexmfTree(root: string): TexmfIndex {
	const byName = new Map<string, string[]>();
	const walk = (dir: string) => {
		for (const entry of readdirSync(dir).sort()) {
			const path = join(dir, entry);
			const stats = statSync(path);
			if (stats.isDirectory()) walk(path);
			else {
				const list = byName.get(entry) ?? [];
				list.push(path);
				byName.set(entry, list);
			}
		}
	};
	walk(root);
	for (const list of byName.values()) list.sort();
	return { byName };
}

/** Pick the best candidate path for a request, or null when absent. */
export function resolveRequest(index: TexmfIndex, request: RecordedRequest): string | null {
	const candidates = index.byName.get(request.name);
	if (!candidates || candidates.length === 0) return null;
	const hint = FORMAT_DIR_HINTS[request.format];
	if (hint) {
		const preferred = candidates.find((p) => p.includes(hint));
		if (preferred) return preferred;
	}
	return candidates[0];
}

export interface FetchedClosure {
	/** `{format}/{name}` → file bytes, ready for planStore. */
	resolved: Map<string, Uint8Array>;
	missing: RecordedRequest[];
}

export function fetchClosure(index: TexmfIndex, requests: RecordedRequest[]): FetchedClosure {
	const resolved = new Map<string, Uint8Array>();
	const missing: RecordedRequest[] = [];
	for (const request of requests) {
		const path = resolveRequest(index, request);
		if (path === null) {
			missing.push(request);
			continue;
		}
		resolved.set(`${request.format}/${request.name}`, new Uint8Array(readFileSync(path)));
	}
	return { resolved, missing };
}

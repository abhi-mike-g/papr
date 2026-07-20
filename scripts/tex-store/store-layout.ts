// FR-057 emitters (pure planning — the CLI does the fs writes): the long-tail
// static store ({kpseFormat}/{filename}, hostable on any static host) and the
// core-pack bundle, both tlVersion-pinned, each with a manifest (sizes +
// sha256 for reproducibility checks) and gzip/brotli precompressed siblings
// so dumb static hosts still serve compressed.
import { createHash } from 'node:crypto';
import { brotliCompressSync, constants as zlibConstants, gzipSync } from 'node:zlib';

export interface PlannedFile {
	/** Path relative to the output root, e.g. `26/booktabs.sty(.gz|.br)`. */
	path: string;
	bytes: Uint8Array;
}

export interface ManifestEntry {
	path: string;
	size: number;
	sha256: string;
}

export interface StoreManifest {
	kind: 'papr-tex-store' | 'papr-tex-core';
	tlVersion: string;
	fileCount: number;
	totalSize: number;
	files: ManifestEntry[];
	/** Core pack only: package names the bundle provides (recorder). */
	corePackages?: string[];
}

function sha256(bytes: Uint8Array): string {
	return createHash('sha256').update(bytes).digest('hex');
}

function compressSiblings(path: string, bytes: Uint8Array): PlannedFile[] {
	const buffer = Buffer.from(bytes);
	return [
		{ path: `${path}.gz`, bytes: new Uint8Array(gzipSync(buffer, { level: 9 })) },
		{
			path: `${path}.br`,
			bytes: new Uint8Array(
				brotliCompressSync(buffer, {
					params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 9 }
				})
			)
		}
	];
}

export function manifestFor(
	kind: StoreManifest['kind'],
	entries: ReadonlyMap<string, Uint8Array>,
	tlVersion: string,
	corePackages?: string[]
): StoreManifest {
	const files = [...entries.entries()]
		.map(([path, bytes]) => ({ path, size: bytes.byteLength, sha256: sha256(bytes) }))
		.sort((a, b) => (a.path < b.path ? -1 : 1));
	return {
		kind,
		tlVersion,
		fileCount: files.length,
		totalSize: files.reduce((sum, f) => sum + f.size, 0),
		files,
		...(corePackages ? { corePackages } : {})
	};
}

/**
 * Plan the store's on-disk layout: every entry keyed `{format}/{name}` gets
 * its raw file plus .gz/.br siblings, and `manifest.json` sits at the root.
 * Deterministic: same input map → byte-identical plan (manifest sorted, no
 * timestamps) so a rebuild can be diffed against a published store.
 */
export function planStore(
	entries: ReadonlyMap<string, Uint8Array>,
	tlVersion: string,
	options: { precompress?: boolean } = {}
): PlannedFile[] {
	const precompress = options.precompress ?? true;
	const planned: PlannedFile[] = [];
	for (const [path, bytes] of [...entries.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
		if (!/^\d+\/[^/\\]+$/.test(path)) {
			throw new Error(`store entry '${path}' is not {kpseFormat}/{filename}`);
		}
		planned.push({ path, bytes });
		if (precompress) planned.push(...compressSiblings(path, bytes));
	}
	const manifest = manifestFor('papr-tex-store', entries, tlVersion);
	planned.push({
		path: 'manifest.json',
		bytes: new TextEncoder().encode(JSON.stringify(manifest, null, '\t') + '\n')
	});
	return planned;
}

/**
 * Plan the core pack: the engine runtime subset (wasm + glue + data),
 * precompressed the same way, with its own manifest documenting the bundled
 * package list. Served under /busytex/ (or a CDN mirror of it).
 */
export function planCorePack(
	runtimeFiles: ReadonlyMap<string, Uint8Array>,
	tlVersion: string,
	corePackages: string[]
): PlannedFile[] {
	const planned: PlannedFile[] = [];
	for (const [path, bytes] of [...runtimeFiles.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
		if (/[/\\]/.test(path)) throw new Error(`core pack entry '${path}' must be a bare filename`);
		planned.push({ path, bytes });
		planned.push(...compressSiblings(path, bytes));
	}
	const manifest = manifestFor('papr-tex-core', runtimeFiles, tlVersion, corePackages);
	planned.push({
		path: 'manifest.json',
		bytes: new TextEncoder().encode(JSON.stringify(manifest, null, '\t') + '\n')
	});
	return planned;
}

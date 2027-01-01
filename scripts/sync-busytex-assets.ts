// Syncs the texlyre-busytex runtime assets (FR-055, DR-011) into gitignored
// static/busytex/ — the engine wasm, its emscripten glue/pipeline/worker, and
// the texlive-basic core data pack. Like the Excalidraw/Typst syncs the
// output is never vendored into git; unlike them the upstream ships a single
// ~504 MB release tarball (busytex-assets.tar.gz), so:
//
//   - If all runtime files are already present (this repo's dev boxes), the
//     sync is a full no-op — no network, nothing downloaded.
//   - Otherwise the pinned release tarball is downloaded once into vendor/
//     (kept: it is also the input for scripts/build-tex-core.ts in Phase 6b2)
//     and the runtime subset is extracted. Run that first sync on a machine
//     with bandwidth to spare — NOT the 8 GB dev box mid-session.
//
// The pin tracks the spike-verified engine (texlyre-busytex 1.1.1, TeX Live
// 2026, emscripten 5.0.4 — docs/spikes/phase0-REPORT.md). Treat updates as
// deliberate engine upgrades, never a routine bump.
import { createWriteStream, existsSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const PIN = 'assets-v1.1.1';
const TARBALL_URL = `https://github.com/TeXlyre/texlyre-busytex/releases/download/${PIN}/busytex-assets.tar.gz`;

/** The runtime subset the app serves from /busytex/ (of the full tarball). */
const RUNTIME_FILES = [
	'busytex.js',
	'busytex.wasm',
	'busytex_pipeline.js',
	'busytex_worker.js',
	'texlive-basic.js',
	'texlive-basic.data',
	'versions.txt'
];

const root = join(import.meta.dir, '..');
const dest = join(root, 'static', 'busytex');
const vendorDir = join(root, 'vendor');
const tarball = join(vendorDir, `busytex-assets-${PIN}.tar.gz`);

const missing = RUNTIME_FILES.filter((f) => !existsSync(join(dest, f)));
if (missing.length === 0) {
	console.log(
		`sync-busytex-assets: all ${RUNTIME_FILES.length} runtime files present (pin ${PIN})`
	);
	process.exit(0);
}

console.log(`sync-busytex-assets: missing ${missing.join(', ')} — syncing from ${PIN}`);
mkdirSync(dest, { recursive: true });
mkdirSync(vendorDir, { recursive: true });

if (!existsSync(tarball)) {
	console.log(`sync-busytex-assets: downloading ${TARBALL_URL} (~504 MB, one time)…`);
	const res = await fetch(TARBALL_URL);
	if (!res.ok || !res.body) {
		console.error(`sync-busytex-assets: download failed (HTTP ${res.status})`);
		process.exit(1);
	}
	// Stream to disk by hand: on Bun 1.3.7 `Bun.write(path, response)` spins
	// forever when a body with a Content-Length arrives at network speed (a fast
	// localhost server doesn't reproduce it). Rename only once complete, so an
	// interrupted download is never mistaken for the finished tarball above.
	const partial = `${tarball}.part`;
	await pipeline(Readable.fromWeb(res.body), createWriteStream(partial));
	renameSync(partial, tarball);
	console.log(`sync-busytex-assets: saved ${tarball} (${statSync(tarball).size} bytes)`);
}

// The tarball nests files under a top directory; extract just the runtime
// subset with the leading component stripped.
const args = RUNTIME_FILES.map((f) => `--wildcards */${f}`).join(' ');
const proc = Bun.spawnSync(
	['sh', '-c', `tar -xzf '${tarball}' -C '${dest}' --strip-components=1 ${args}`],
	{ stdout: 'inherit', stderr: 'inherit' }
);
if (proc.exitCode !== 0) {
	console.error('sync-busytex-assets: extraction failed');
	process.exit(1);
}

const stillMissing = RUNTIME_FILES.filter((f) => !existsSync(join(dest, f)));
if (stillMissing.length > 0) {
	console.error(`sync-busytex-assets: extraction incomplete — missing ${stillMissing.join(', ')}`);
	process.exit(1);
}
console.log(`sync-busytex-assets: synced ${RUNTIME_FILES.length} files → ${dest}`);

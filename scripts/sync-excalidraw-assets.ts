// Copies Excalidraw's font assets from the installed package into static/ so
// the app self-hosts them via window.EXCALIDRAW_ASSET_PATH — the package's
// esm.sh CDN fallback must never fire at runtime (FR-050 principle, DR-004).
// Runs before `dev` and `build` (see package.json); output is gitignored and
// re-synced from node_modules, so it can never drift from the installed
// package's hashed font filenames.
import { cpSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dir, '..');
const src = join(root, 'node_modules/@excalidraw/excalidraw/dist/prod/fonts');
const dest = join(root, 'static/excalidraw-assets/fonts');

if (!existsSync(src)) {
	console.error(`sync-excalidraw-assets: ${src} not found — run \`bun install\` first`);
	process.exit(1);
}

rmSync(dest, { recursive: true, force: true });
cpSync(src, dest, { recursive: true });
console.log(`sync-excalidraw-assets: synced ${src} → ${dest}`);

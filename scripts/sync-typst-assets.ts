// Self-hosts the Typst default 'text' font set (FR-050 AC: typst.ts's CDN
// font loading is disabled; fonts must never be fetched from a CDN at
// runtime). Downloads the pinned typst-assets tag ONCE into gitignored
// static/typst-assets/fonts/ — after that the sync is offline (files are
// hash-stable per tag; re-download only if missing). The worker points
// preloadFontAssets at /typst-assets/fonts/ (same-origin, e2e-guarded).
//
// The list mirrors `_textFonts` in @myriaddreamin/typst.ts options.init —
// keep the pin in step with the installed typst.ts version (0.7.x → v0.13.1).
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const PIN = 'v0.13.1';
const SOURCE = `https://cdn.jsdelivr.net/gh/typst/typst-assets@${PIN}/files/fonts/`;
const FONTS = [
	'DejaVuSansMono-Bold.ttf',
	'DejaVuSansMono-BoldOblique.ttf',
	'DejaVuSansMono-Oblique.ttf',
	'DejaVuSansMono.ttf',
	'LibertinusSerif-Bold.otf',
	'LibertinusSerif-BoldItalic.otf',
	'LibertinusSerif-Italic.otf',
	'LibertinusSerif-Regular.otf',
	'LibertinusSerif-Semibold.otf',
	'LibertinusSerif-SemiboldItalic.otf',
	'NewCM10-Bold.otf',
	'NewCM10-BoldItalic.otf',
	'NewCM10-Italic.otf',
	'NewCM10-Regular.otf',
	'NewCMMath-Bold.otf',
	'NewCMMath-Book.otf',
	'NewCMMath-Regular.otf'
];

const dest = join(import.meta.dir, '..', 'static', 'typst-assets', 'fonts');
mkdirSync(dest, { recursive: true });

const missing = FONTS.filter((f) => !existsSync(join(dest, f)));
if (missing.length === 0) {
	console.log(`sync-typst-assets: all ${FONTS.length} fonts present (pin ${PIN})`);
	process.exit(0);
}

console.log(`sync-typst-assets: fetching ${missing.length} font(s) @ ${PIN}…`);
let failed = 0;
for (const font of missing) {
	try {
		const res = await fetch(SOURCE + font);
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		writeFileSync(join(dest, font), new Uint8Array(await res.arrayBuffer()));
		console.log(`  ✓ ${font}`);
	} catch (error) {
		console.error(`  ✗ ${font}: ${String(error)}`);
		failed += 1;
	}
}
if (failed > 0) {
	console.error(
		`sync-typst-assets: ${failed} font(s) missing — one-time network access is required to seed them`
	);
	process.exit(1);
}

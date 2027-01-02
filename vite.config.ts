import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { SvelteKitPWA } from '@vite-pwa/sveltekit';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';

// Per-build revision for the precached SPA entry (invalidates the offline
// shell on each deploy).
const swRevision = String(Date.now());

// `mode` is 'test' under Vitest, 'production'/'development' for build/dev.
export default defineConfig(({ mode }) => ({
	plugins: [
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},

			// papr is a client-only SPA with dynamic routes (/project/[id]) — no
			// prerenderable page set, so adapter-static runs in fallback mode
			// (DR-001; Phase 0 spike A). The deploy host must rewrite unknown
			// paths to index.html.
			adapter: adapter({ fallback: 'index.html' })
		}),
		// PWA (FR-130): Workbox precache of the app shell via injectManifest, so
		// the SAME service worker also carries the /papr-tex/ resolver (DR-011) —
		// one worker, one root scope, no registration interplay (Phase 9
		// unification). SvelteKit registers src/service-worker.ts; this plugin
		// injects the precache manifest into it. Skip in Vitest.
		...(mode === 'test'
			? []
			: [
					SvelteKitPWA({
						strategies: 'injectManifest',
						srcDir: 'src',
						filename: 'service-worker.ts',
						registerType: 'autoUpdate',
						// SvelteKit already registers the service worker; don't double up.
						injectRegister: false,
						injectManifest: {
							// Fonts are deliberately EXCLUDED from precache (43 catalog
							// families would bloat it by tens of MB) — the service worker
							// runtime-caches them CacheFirst on first use instead (FR-034/
							// FR-121/FR-130). Core-font CSS ships in app.css.
							globPatterns: ['**/*.{js,css,html,svg,ico,png}'],
							// Lazy, multi-MB engine payloads never enter the shell precache
							// (NFR-01): busytex + typst wasm/fonts, the tex-store fixture,
							// excalidraw assets.
							globIgnores: [
								'**/busytex/**',
								'**/typst-assets/**',
								'**/tex-store/**',
								'**/excalidraw-assets/**'
							],
							maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
							// The adapter-static SPA fallback isn't in the client output when
							// the plugin globs, so add the app entry ("/") explicitly — the SW
							// fetches + caches it at install for offline navigations (FR-130).
							// The per-build revision invalidates it on each deploy.
							additionalManifestEntries: [{ url: '/', revision: swRevision }]
						},
						manifest: {
							name: 'papr — local-first writing studio',
							short_name: 'papr',
							description:
								'A local-first writing studio: notes, books, diagrams, and typesetting — all in your browser.',
							// Manifest JSON needs literal colors (not CSS vars); these mirror
							// the light-theme --bg token (Design.md §2).
							theme_color: '#f6f4ee',
							background_color: '#f6f4ee',
							display: 'standalone',
							start_url: '/',
							scope: '/',
							icons: [
								{ src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
								{ src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'maskable' }
							]
						},
						kit: { adapterFallback: 'index.html' }
					})
				])
	],
	// Dev server only. Vite bundles dependencies before the first page load, from a
	// scan that starts at the route files. A dependency the scan misses is found
	// mid-load: Vite bundles again and force-reloads the page, losing whatever was
	// just clicked (the dev smoke's flake on a cold CI runner). So scan what the
	// routes don't lead to, as well: the service worker, the workers, and the
	// components' own lazy imports (pdf.js).
	optimizeDeps: {
		entries: ['src/service-worker.ts', 'src/workers/*.ts', 'src/lib/**/*.svelte'],
		// The scan reads only a component's script, so a lazy import inside a function
		// that only the markup uses (MathBlockView's `use:mathFieldHost`) looks unused.
		include: ['mathlive']
	},
	// Under Vitest only, resolve Svelte's browser build so component tests can
	// mount() in jsdom (the server build has no mount). Scoped to test mode so the
	// real static build is untouched; node persistence tests don't import the
	// Svelte runtime, so this doesn't affect them.
	resolve: mode === 'test' ? { conditions: ['browser'] } : {},
	test: {
		// scripts/**: the tex-store build tooling (FR-057) is unit-tested too.
		include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
		setupFiles: ['src/tests/setup.ts'],
		// 8 GB dev box — cap Vitest fan-out (see playwright.config.ts)
		maxWorkers: 2
	}
}));

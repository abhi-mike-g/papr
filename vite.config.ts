import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';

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
		})
	],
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

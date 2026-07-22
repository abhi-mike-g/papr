import { defineConfig } from '@playwright/test';

// DEV-MODE smoke config: runs tests/dev-smoke.test.ts against `bun dev` (Vite
// dev server, ES-module workers) instead of the production build + preview that
// the main config (playwright.config.ts) uses. This is the regression gate for
// dev/prod worker asymmetry — see tests/dev-smoke.test.ts.
//
// Run: env -u LD_LIBRARY_PATH bun run test:e2e:dev   (LD_LIBRARY_PATH unset per
// CLAUDE.md's dev-box note). CI runs it as its own step.
export default defineConfig({
	testDir: 'tests',
	testMatch: 'dev-smoke.test.ts',
	// The typeset engines are the heaviest objects in the project — boot ONE at
	// a time regardless of environment (same reason the LaTeX suite is serial),
	// so this stays workers:1 even on CI.
	workers: 1,
	fullyParallel: false,
	timeout: 240_000,
	webServer: {
		command: 'bun dev',
		port: 5173,
		reuseExistingServer: !process.env.CI,
		timeout: 180_000
	},
	use: {
		baseURL: 'http://localhost:5173',
		launchOptions: {
			// NVIDIA hybrid graphics + tight /dev/shm on the dev box (see the main
			// config); harmless on CI.
			args: ['--disable-gpu', '--disable-dev-shm-usage']
		}
	}
});

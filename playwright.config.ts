import { defineConfig } from '@playwright/test';

export default defineConfig({
	testDir: 'tests',
	// The dev-mode smoke runs against `bun dev` via playwright.dev.config.ts, not
	// this production-build config — exclude it here.
	testIgnore: 'dev-smoke.test.ts',
	// 8 GB dev box — typeset engines OOM under parallel Chromium, so run serial
	// LOCALLY. CI runners have the headroom, so let Playwright parallelize there
	// (the LaTeX suite stays serial via its own describe.serial regardless).
	workers: process.env.CI ? undefined : 1,
	fullyParallel: !!process.env.CI,
	webServer: {
		// CI syncs the engine assets and builds in their own workflow steps (a cold
		// sync is a ~504 MB download), so there this only serves the finished build.
		command: process.env.CI ? 'bun run preview' : 'bun run build && bun run preview',
		port: 4173,
		reuseExistingServer: !process.env.CI,
		// 60 s is Playwright's default.
		timeout: process.env.CI ? 120_000 : 60_000
	},
	use: {
		baseURL: 'http://localhost:4173',
		launchOptions: {
			// NVIDIA hybrid graphics on this box freezes via GPU-driver memory
			// starvation; /dev/shm is tight — keep Chromium off both.
			args: ['--disable-gpu', '--disable-dev-shm-usage']
		}
	}
});

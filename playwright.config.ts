import { defineConfig } from '@playwright/test';

export default defineConfig({
	testDir: 'tests',
	// 8 GB dev box — typeset engines OOM under parallel Chromium
	workers: 1,
	fullyParallel: false,
	webServer: {
		command: 'bun run build && bun run preview',
		port: 4173,
		reuseExistingServer: !process.env.CI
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

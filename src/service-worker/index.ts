/// <reference types="@sveltejs/kit" />
/// <reference lib="webworker" />
// papr's Service Worker (SvelteKit-bundled, auto-registered). Its ONLY job
// is the /papr-tex/ LaTeX package-resolver route (FR-056, DR-011): requests
// under /papr-tex/ get respondWith'd through the tiered resolver; every
// other request is left alone (no respondWith → default network handling),
// so the app's caching/offline story is untouched. This stays a standalone
// worker for the MVP — PWA/offline-shell caching (Workbox unification) is a
// Phase 9 concern, and standalone wins any registration-interplay question.
//
// skipWaiting + clients.claim: the resolver must control existing pages
// immediately — the engine's sync XHRs come from a dedicated worker of the
// page, which is only intercepted once the page is controlled.
import { handlePaprTex, isPaprTexRequest } from './papr-tex';

const sw = self as unknown as ServiceWorkerGlobalScope;

sw.addEventListener('install', () => {
	void sw.skipWaiting();
});

sw.addEventListener('activate', (event) => {
	event.waitUntil(sw.clients.claim());
});

sw.addEventListener('fetch', (event) => {
	const url = new URL(event.request.url);
	if (isPaprTexRequest(url)) handlePaprTex(event);
});

/// <reference lib="webworker" />
// papr's unified Service Worker (FR-130 + DR-011). ONE worker, two jobs at the
// same root scope — so there is no registration interplay and no scope overlap
// to reason about. This is the Phase 9 unification of the Phase 6b1 standalone
// resolver SW into the PWA shell cache:
//   1. Workbox precache of the app shell → installable + offline-identical.
//   2. The /papr-tex/ LaTeX package-resolver route (behaviour unchanged).
// @vite-pwa/sveltekit injects the precache manifest (self.__WB_MANIFEST) at
// build; SvelteKit registers this file as the app's service worker.
import { matchPrecache, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';
import { handlePaprTex, isPaprTexRequest } from '$lib/typeset/latex/papr-tex-handler';

const sw = self as unknown as ServiceWorkerGlobalScope;

// Fonts (FR-034/FR-121, FR-130): self-hosted @fontsource woff2 lazy-load on
// first use and are NOT precached (they'd bloat the shell) — runtime-cache them
// CacheFirst so they stay available offline afterward. The URLs are content-
// hashed (immutable); an uncached-offline font falls back to its category stack
// via font-display:swap — never a broken render.
registerRoute(
	({ request }) => request.destination === 'font',
	new CacheFirst({
		cacheName: 'papr-fonts',
		plugins: [new ExpirationPlugin({ maxEntries: 80, purgeOnQuotaError: true })]
	})
);
// __WB_MANIFEST is injected by @vite-pwa/sveltekit at BUILD time. In `bun dev`
// the plugin is inactive, so it is undefined — default to [] so this SW still
// evaluates + registers cleanly in dev (no precache there, which is correct;
// otherwise precacheAndRoute(undefined) throws "script evaluation failed").
const manifest =
	(self as unknown as { __WB_MANIFEST?: Parameters<typeof precacheAndRoute>[0] }).__WB_MANIFEST ??
	[];

// App-shell precache (cache-first for hashed JS/CSS/fonts + the app entry "/").
// The LaTeX/Typst/tex-store payloads are excluded in the plugin config — lazy +
// huge, never precached (NFR-01).
precacheAndRoute(manifest);

// SPA navigations are NETWORK-FIRST (FR-130): online, the static host returns
// the shell for the ACTUAL url (each route ships its own hydration entry — a
// cache-first fallback would pin every deep link to the cached "/" shell and
// hydrate the wrong route). Offline, fall back to the precached app entry so
// the app still boots. Precached "/" itself is served cache-first by the route
// above; only un-precached deep links (/project/[id], /settings) reach here.
registerRoute(
	new NavigationRoute(async ({ request }) => {
		try {
			return await fetch(request);
		} catch {
			return (await matchPrecache('/')) ?? Response.error();
		}
	})
);

// The resolver must control existing pages immediately: the engine's sync XHRs
// come from a page-owned worker, intercepted only once the page is controlled.
sw.addEventListener('install', () => {
	void sw.skipWaiting();
});
sw.addEventListener('activate', (event) => {
	event.waitUntil(sw.clients.claim());
});

// /papr-tex/ is dynamic (never precached) → handled here; app assets and
// navigations fall through to the Workbox routes registered above.
sw.addEventListener('fetch', (event) => {
	const url = new URL(event.request.url);
	if (isPaprTexRequest(url)) handlePaprTex(event);
});

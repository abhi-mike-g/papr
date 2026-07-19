/// <reference lib="webworker" />
// The /papr-tex/ resolver route (FR-056, DR-011): on a kpathsea miss the
// LaTeX engine issues a sync XHR GET /papr-tex/{kpseFormat}/{filename} from
// inside its dedicated worker; this handler answers it through the tiered
// package resolver (OPFS fetch-cache → remote store → structured miss) and
// posts resolver events to every client so the page can show "Fetching
// `tikz`… needs network" and the package-named offline diagnostic.
import {
	resolvePackageFile,
	type ResolverEvent,
	type ResolverIo
} from '$lib/typeset/latex/package-resolver';
import { getPackageFile, putPackageFile } from '$lib/persistence/tex-cache-repo';
import { getSetting } from '$lib/persistence/settings-repo';
import {
	DEFAULT_TEX_STORE_ENDPOINT,
	PAPR_TEX_ROUTE,
	SETTING_TEX_STORE_ENDPOINT,
	TL_VERSION
} from '$lib/typeset/latex/constants';

const sw = self as unknown as ServiceWorkerGlobalScope;

/** Resolver events → every window client (PreviewPane affordances). */
function notifyClients(event: ResolverEvent): void {
	void sw.clients.matchAll({ includeUncontrolled: true }).then((clients) => {
		for (const client of clients) client.postMessage({ type: 'papr-tex', ...event });
	});
}

const io: ResolverIo = {
	getCached: (path) => getPackageFile(path, TL_VERSION),
	putCached: async (path, blob) => {
		await putPackageFile(path, TL_VERSION, blob);
	},
	getEndpoint: () => getSetting(SETTING_TEX_STORE_ENDPOINT, DEFAULT_TEX_STORE_ENDPOINT),
	fetchRemote: (url) => fetch(url),
	notify: notifyClients
};

export function isPaprTexRequest(url: URL): boolean {
	return url.origin === sw.location.origin && url.pathname.startsWith(PAPR_TEX_ROUTE);
}

export function handlePaprTex(event: FetchEvent): void {
	const url = new URL(event.request.url);
	const rest = url.pathname.slice(PAPR_TEX_ROUTE.length);
	const slash = rest.indexOf('/');
	const format = slash === -1 ? '' : rest.slice(0, slash);
	let name = '';
	if (slash !== -1) {
		try {
			name = decodeURIComponent(rest.slice(slash + 1));
		} catch {
			// Malformed escape — resolvePackageFile rejects the empty name.
		}
	}
	event.respondWith(resolvePackageFile(format, name, io));
}

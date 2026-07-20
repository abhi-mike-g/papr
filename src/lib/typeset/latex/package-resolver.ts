// The hybrid package resolver behind the /papr-tex/ Service Worker route
// (FR-056, DR-011). On a kpathsea miss the engine issues a sync XHR
// GET /papr-tex/{kpseFormat}/{filename}; this module answers it in tier
// order:
//
//   1. bundled core — the engine's own EM_PRELOAD_CACHE preload: a miss
//      reaching us already means "not in core", so this tier is implicit
//      (Phase 6b2's core manifest may add an explicit OPFS core tier here);
//   2. OPFS fetch-cache — tex-cache-repo records, app-global;
//   3. remote static store — the configured endpoint, response VALIDATED
//      (content-type + magic bytes; an SPA fallback's index.html for a
//      missing file registers as a miss, never a hit), write-through cached;
//   4. structured miss — 404; offline/unreachable stores additionally notify
//      the page so the UI can name the package + offer retry (FR-058 shape).
//
// IO is injected so the tier logic unit-tests without a Service Worker.
// In-flight requests for the same path are deduped (FR-056 AC).

export interface ResolverEvent {
	kind: 'fetching' | 'fetched' | 'offline-miss' | 'invalid-response';
	/** The requested filename, e.g. `paprnote.sty`. */
	name: string;
}

export interface ResolverIo {
	/** OPFS fetch-cache lookup, key `{format}/{name}` (tex-cache-repo). */
	getCached(path: string): Promise<Blob | null>;
	/** Write-through into the OPFS fetch-cache. */
	putCached(path: string, blob: Blob): Promise<void>;
	/** The configured store endpoint (settings-backed; FR-056 AC). */
	getEndpoint(): Promise<string>;
	fetchRemote(url: string): Promise<Response>;
	/** Surface resolver events to the page (SW → clients). */
	notify(event: ResolverEvent): void;
}

/**
 * kpathsea consults the remote for more than packages: the project's own
 * not-yet-existing artifacts (`main.aux`) and font-metric probes (`cmr10.vf`)
 * for every compile. These 404 fast — no store round-trip — and feed the
 * engine's persistent miss list (spike trap; FR-056 AC).
 */
const NON_PACKAGE_PROBE =
	/\.(aux|log|toc|out|lof|lot|nav|snm|vrb|bbl|blg|idx|ind|ilg|fls|synctex(\.gz)?|vf)$/i;

/**
 * Shared classifier: also used by scripts/tex-store's request recorder so the
 * store build and the runtime resolver agree on what is never a store file.
 */
export function isNonPackageProbe(name: string): boolean {
	return NON_PACKAGE_PROBE.test(name);
}

/** Engine guarantees bare filenames (no '/'), ≤255 chars — reject the rest. */
function isPlausibleRequest(format: string, name: string): boolean {
	return /^\d+$/.test(format) && name.length > 0 && name.length <= 255 && !/[/\\]/.test(name);
}

function miss(reason: string): Response {
	return new Response(null, { status: 404, headers: { 'X-Papr-Tex': reason } });
}

function hit(body: ArrayBuffer | Blob, tier: string): Response {
	return new Response(body, {
		status: 200,
		headers: { 'Content-Type': 'application/octet-stream', 'X-Papr-Tex': tier }
	});
}

/** True when the bytes look like an HTML document (SPA fallback trap). */
export function looksLikeHtml(bytes: Uint8Array): boolean {
	const head = new TextDecoder('utf-8', { fatal: false })
		.decode(bytes.subarray(0, 256))
		.replace(/^\uFEFF/, '')
		.trimStart()
		.toLowerCase();
	return head.startsWith('<!doctype') || head.startsWith('<html') || head.startsWith('<head');
}

const inFlight = new Map<string, Promise<Response>>();

/**
 * Resolve one engine request. Returns a Response suitable for
 * FetchEvent.respondWith; safe to call concurrently for the same path.
 */
export function resolvePackageFile(
	format: string,
	name: string,
	io: ResolverIo
): Promise<Response> {
	if (!isPlausibleRequest(format, name)) return Promise.resolve(miss('bad-request'));
	if (NON_PACKAGE_PROBE.test(name)) return Promise.resolve(miss('non-package-probe'));

	const key = `${format}/${name}`;
	const pending = inFlight.get(key);
	if (pending) return pending.then((r) => r.clone());

	const resolution = resolveTiers(key, format, name, io).finally(() => inFlight.delete(key));
	inFlight.set(key, resolution);
	// Clone for every awaiter so the shared original body is never consumed.
	return resolution.then((r) => r.clone());
}

/** kpathsea's `tex` file format — .sty/.cls/.tex package inputs. */
const KPSE_TEX_FORMAT = '26';

async function resolveTiers(
	key: string,
	format: string,
	name: string,
	io: ResolverIo
): Promise<Response> {
	// Only tex-format requests are user-meaningful "package" moments. XeTeX
	// probes ~20 optional font forms (.ofm, opentype variants of core fonts)
	// on EVERY compile; those resolve through the same tiers + validation but
	// silently — surfacing "Fetching ec-lmbx12…" or naming them as offline
	// packages would be noise, not information.
	const notify = format === KPSE_TEX_FORMAT ? io.notify : () => {};
	// Tier 2 — OPFS fetch-cache.
	const cached = await io.getCached(key).catch(() => null);
	if (cached) return hit(cached, 'cache');

	// Tier 3 — remote static store.
	const endpoint = await io.getEndpoint();
	const url = `${endpoint}${endpoint.endsWith('/') ? '' : '/'}${key
		.split('/')
		.map(encodeURIComponent)
		.join('/')}`;
	notify({ kind: 'fetching', name });

	let response: Response;
	try {
		response = await io.fetchRemote(url);
	} catch {
		// Tier 4 — unreachable store: a structured, named offline miss.
		notify({ kind: 'offline-miss', name });
		return miss('offline');
	}
	if (response.status >= 500) {
		notify({ kind: 'offline-miss', name });
		return miss('store-unavailable');
	}
	if (!response.ok) return miss('store-miss');

	// NEVER trust a bare 200 (spike trap): SPA fallbacks return index.html
	// for missing store files, and the engine would write HTML into a .sty.
	const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
	const bytes = new Uint8Array(await response.arrayBuffer());
	if (bytes.byteLength === 0) return miss('empty-response');
	if (contentType.includes('text/html') || looksLikeHtml(bytes)) {
		notify({ kind: 'invalid-response', name });
		return miss('invalid-response');
	}

	// Write-through to the app-global OPFS cache; a cache write failure must
	// not fail the compile — the bytes are still good.
	await io.putCached(key, new Blob([bytes])).catch(() => {});
	notify({ kind: 'fetched', name });
	return hit(bytes.buffer as ArrayBuffer, 'store');
}

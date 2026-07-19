// FR-056 resolver tiers, dedupe, and response validation (DR-011 hardening:
// never trust a bare 200 — the spike watched an SPA fallback feed index.html
// into a .sty).
import { describe, expect, it, vi } from 'vitest';
import { looksLikeHtml, resolvePackageFile, type ResolverIo } from './package-resolver';

function makeIo(over: Partial<ResolverIo> = {}): ResolverIo & {
	events: string[];
	putCached: ReturnType<typeof vi.fn>;
} {
	const events: string[] = [];
	const io = {
		events,
		getCached: over.getCached ?? vi.fn(async () => null),
		putCached: (over.putCached as ReturnType<typeof vi.fn>) ?? vi.fn(async () => {}),
		getEndpoint: over.getEndpoint ?? vi.fn(async () => '/tex-store/'),
		fetchRemote: over.fetchRemote ?? vi.fn(async () => new Response('%% sty', { status: 200 })),
		notify:
			over.notify ??
			((event: { kind: string; name: string }) => {
				events.push(`${event.kind}:${event.name}`);
			})
	};
	return io as ResolverIo & { events: string[]; putCached: ReturnType<typeof vi.fn> };
}

describe('resolvePackageFile tiers (FR-056)', () => {
	it('serves from the OPFS cache without touching the remote', async () => {
		const fetchRemote = vi.fn();
		const io = makeIo({
			getCached: vi.fn(async () => new Blob(['%% cached sty'])),
			fetchRemote
		});
		const res = await resolvePackageFile('26', 'cached-a.sty', io);
		expect(res.status).toBe(200);
		expect(res.headers.get('X-Papr-Tex')).toBe('cache');
		expect(await res.text()).toBe('%% cached sty');
		expect(fetchRemote).not.toHaveBeenCalled();
	});

	it('fetches a cache miss from the store and writes through', async () => {
		const io = makeIo({
			fetchRemote: vi.fn(async (url: string) => {
				expect(url).toBe('/tex-store/26/fetch-a.sty');
				return new Response('%% fetched sty', { status: 200 });
			})
		});
		const res = await resolvePackageFile('26', 'fetch-a.sty', io);
		expect(res.status).toBe(200);
		expect(res.headers.get('X-Papr-Tex')).toBe('store');
		expect(await res.text()).toBe('%% fetched sty');
		expect(io.putCached).toHaveBeenCalledTimes(1);
		expect(io.putCached.mock.calls[0][0]).toBe('26/fetch-a.sty');
		expect(io.events).toEqual(['fetching:fetch-a.sty', 'fetched:fetch-a.sty']);
	});

	it('respects the configured endpoint (settings key, FR-056 AC)', async () => {
		const fetchRemote = vi.fn(async () => new Response('%% sty', { status: 200 }));
		const io = makeIo({
			getEndpoint: vi.fn(async () => 'https://store.example/tl2026'),
			fetchRemote
		});
		await resolvePackageFile('26', 'endpoint-a.sty', io);
		expect(fetchRemote).toHaveBeenCalledWith('https://store.example/tl2026/26/endpoint-a.sty');
	});

	it('dedupes concurrent requests for the same path', async () => {
		let resolveFetch: (r: Response) => void = () => {};
		const fetchRemote = vi.fn(() => new Promise<Response>((resolve) => (resolveFetch = resolve)));
		const io = makeIo({ fetchRemote });
		const [a, b] = [
			resolvePackageFile('26', 'dedupe-a.sty', io),
			resolvePackageFile('26', 'dedupe-a.sty', io)
		];
		// The cache tier is awaited before fetchRemote runs — let it settle.
		await vi.waitFor(() => expect(fetchRemote).toHaveBeenCalled());
		resolveFetch(new Response('%% deduped', { status: 200 }));
		const [ra, rb] = await Promise.all([a, b]);
		expect(fetchRemote).toHaveBeenCalledTimes(1);
		expect(await ra.text()).toBe('%% deduped');
		expect(await rb.text()).toBe('%% deduped');
	});

	it('a store 404 is a clean miss — no offline event', async () => {
		const io = makeIo({ fetchRemote: vi.fn(async () => new Response(null, { status: 404 })) });
		const res = await resolvePackageFile('26', 'missing-a.sty', io);
		expect(res.status).toBe(404);
		expect(res.headers.get('X-Papr-Tex')).toBe('store-miss');
		expect(io.events).toEqual(['fetching:missing-a.sty']);
	});

	it('non-tex-format requests (font probes) resolve silently — no UI events', async () => {
		// XeTeX probes optional font forms (format 20 .ofm etc.) every compile;
		// they use the same tiers + validation but must never surface as
		// "Fetching …" or offline-package noise.
		const io = makeIo({
			fetchRemote: vi.fn(async () => {
				throw new TypeError('Failed to fetch');
			})
		});
		const res = await resolvePackageFile('20', 'ec-lmbx12.ofm', io);
		expect(res.status).toBe(404);
		expect(io.events).toEqual([]);
	});

	it('an unreachable store is a structured offline miss naming the package', async () => {
		const io = makeIo({
			fetchRemote: vi.fn(async () => {
				throw new TypeError('Failed to fetch');
			})
		});
		const res = await resolvePackageFile('26', 'offline-a.sty', io);
		expect(res.status).toBe(404);
		expect(res.headers.get('X-Papr-Tex')).toBe('offline');
		expect(io.events).toContain('offline-miss:offline-a.sty');
	});
});

describe('response validation — never trust a bare 200 (DR-011)', () => {
	it('rejects a text/html content-type', async () => {
		const io = makeIo({
			fetchRemote: vi.fn(
				async () =>
					new Response('%% looks fine', {
						status: 200,
						headers: { 'Content-Type': 'text/html; charset=utf-8' }
					})
			)
		});
		const res = await resolvePackageFile('26', 'html-ct.sty', io);
		expect(res.status).toBe(404);
		expect(res.headers.get('X-Papr-Tex')).toBe('invalid-response');
		expect(io.putCached).not.toHaveBeenCalled();
	});

	it('rejects HTML magic bytes (the SPA index.html fallback)', async () => {
		const io = makeIo({
			fetchRemote: vi.fn(
				async () => new Response('<!doctype html><html><head></head></html>', { status: 200 })
			)
		});
		const res = await resolvePackageFile('26', 'spa-fallback.sty', io);
		expect(res.status).toBe(404);
		expect(res.headers.get('X-Papr-Tex')).toBe('invalid-response');
	});

	it('rejects an empty 200 body', async () => {
		const io = makeIo({ fetchRemote: vi.fn(async () => new Response('', { status: 200 })) });
		const res = await resolvePackageFile('26', 'empty-a.sty', io);
		expect(res.status).toBe(404);
		expect(res.headers.get('X-Papr-Tex')).toBe('empty-response');
	});

	it('looksLikeHtml spots doctype/html/head heads, passes TeX and binaries', () => {
		const enc = (s: string) => new TextEncoder().encode(s);
		expect(looksLikeHtml(enc('  <!DOCTYPE html><html>'))).toBe(true);
		expect(looksLikeHtml(enc('<HTML lang="en">'))).toBe(true);
		expect(looksLikeHtml(enc('\\ProvidesPackage{x}'))).toBe(false);
		expect(looksLikeHtml(new Uint8Array([0, 1, 2, 0x7f]))).toBe(false);
	});
});

describe('non-package probes 404 fast (spike trap)', () => {
	it.each(['main.aux', 'cmr10.vf', 'doc.toc', 'main.synctex.gz', 'main.bbl'])(
		'%s never reaches cache or store',
		async (name) => {
			const getCached = vi.fn();
			const fetchRemote = vi.fn();
			const io = makeIo({ getCached, fetchRemote });
			const res = await resolvePackageFile('26', name, io);
			expect(res.status).toBe(404);
			expect(res.headers.get('X-Papr-Tex')).toBe('non-package-probe');
			expect(getCached).not.toHaveBeenCalled();
			expect(fetchRemote).not.toHaveBeenCalled();
		}
	);

	it('malformed requests are rejected', async () => {
		const io = makeIo();
		expect((await resolvePackageFile('26', 'a/b.sty', io)).status).toBe(404);
		expect((await resolvePackageFile('sty', 'x.sty', io)).status).toBe(404);
		expect((await resolvePackageFile('26', '', io)).status).toBe(404);
	});
});

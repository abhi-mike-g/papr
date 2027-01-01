import { describe, expect, spyOn, test } from 'bun:test';
import { createApp, type Route } from './app';
import { loadConfig } from './config';
import { openDatabase } from './db';

const ORIGIN = 'https://papr.example';

function app(extra: Route[] = []) {
	const config = loadConfig({ ALLOWED_ORIGINS: ORIGIN });
	return createApp({ config, db: openDatabase(':memory:'), now: () => 1 }, extra);
}

const req = (method: string, path: string, headers: Record<string, string> = {}) =>
	new Request(`http://sync.test${path}`, { method, headers });

const codeOf = async (res: Response) =>
	((await res.json()) as { error: { code: string } }).error.code;

describe('routing and named errors (FR-144)', () => {
	test('GET /v1/health answers', async () => {
		const res = await app().fetch(req('GET', '/v1/health'));
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ ok: true });
	});

	test('an unknown path is a named 404', async () => {
		const res = await app().fetch(req('GET', '/v1/nope'));
		expect(res.status).toBe(404);
		expect(await codeOf(res)).toBe('not_found');
	});

	test('a wrong method is a named 405 that lists the right ones', async () => {
		const res = await app().fetch(req('POST', '/v1/health'));
		expect(res.status).toBe(405);
		expect(res.headers.get('allow')).toBe('GET');
		expect(await codeOf(res)).toBe('method_not_allowed');
	});

	test('path parameters reach the handler decoded; a malformed one is a 404', async () => {
		const a = app([['GET', '/v1/echo/:id', ({ params }) => Response.json(params)]]);
		expect(await (await a.fetch(req('GET', '/v1/echo/a%20b'))).json()).toEqual({ id: 'a b' });
		expect((await a.fetch(req('GET', '/v1/echo/%E0%A4%A'))).status).toBe(404);
		expect((await a.fetch(req('GET', '/v1/echo/a/b'))).status).toBe(404);
	});

	test('an unexpected failure is a 500 that leaks nothing', async () => {
		const log = spyOn(console, 'error').mockImplementation(() => {});
		const a = app([
			[
				'GET',
				'/v1/boom',
				() => {
					throw new Error('secret path /srv/data');
				}
			]
		]);
		const res = await a.fetch(req('GET', '/v1/boom'));
		expect(res.status).toBe(500);
		const body = await res.text();
		expect(JSON.parse(body).error.code).toBe('internal');
		expect(body).not.toContain('secret');
		expect(log).toHaveBeenCalledTimes(1);
		log.mockRestore();
	});

	test('nothing is ever cached', async () => {
		expect((await app().fetch(req('GET', '/v1/health'))).headers.get('cache-control')).toBe(
			'no-store'
		);
	});
});

describe('allowed origins (FR-144)', () => {
	test('an allowed origin may read the reply, errors included', async () => {
		for (const path of ['/v1/health', '/v1/nope']) {
			const res = await app().fetch(req('GET', path, { origin: ORIGIN }));
			expect(res.headers.get('access-control-allow-origin')).toBe(ORIGIN);
			expect(res.headers.get('vary')).toBe('Origin');
		}
	});

	test('preflight from an allowed origin permits what the client sends', async () => {
		const res = await app().fetch(
			req('OPTIONS', '/v1/health', { origin: ORIGIN, 'access-control-request-method': 'PATCH' })
		);
		expect(res.status).toBe(204);
		expect(res.headers.get('access-control-allow-origin')).toBe(ORIGIN);
		for (const m of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'])
			expect(res.headers.get('access-control-allow-methods')).toContain(m);
		expect(res.headers.get('access-control-allow-headers')?.toLowerCase()).toContain(
			'authorization'
		);
	});

	test('any other origin is refused before the handler runs', async () => {
		let ran = false;
		const a = app([
			[
				'POST',
				'/v1/act',
				() => {
					ran = true;
					return new Response(null, { status: 204 });
				}
			]
		]);
		for (const method of ['POST', 'OPTIONS']) {
			const res = await a.fetch(req(method, '/v1/act', { origin: 'https://evil.example' }));
			expect(res.status).toBe(403);
			expect(res.headers.get('access-control-allow-origin')).toBeNull();
			expect(await codeOf(res)).toBe('origin_not_allowed');
		}
		expect(ran).toBe(false);
	});
});

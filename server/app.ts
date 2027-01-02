// The HTTP surface (FR-144): routing, allowed origins and error replies. Handlers
// only see requests from an allowed origin, and throw `apiError` to refuse one.
import type { Database } from 'bun:sqlite';
import type { Config } from './config';
import { deviceRoutes } from './devices';
import { apiError, errorResponse } from './errors';
import { profileRoutes } from './profiles';
import { recordRoutes } from './records';

export interface Deps {
	config: Config;
	db: Database;
	now: () => number;
}

export interface Context extends Deps {
	req: Request;
	url: URL;
	params: Record<string, string>;
}

export type Handler = (ctx: Context) => Response | Promise<Response>;
/** Method, path pattern (`:name` matches one segment), handler. */
export type Route = readonly [method: string, pattern: string, handler: Handler];

const ROUTES: readonly Route[] = [
	['GET', '/v1/health', () => Response.json({ ok: true })],
	...profileRoutes,
	...deviceRoutes,
	...recordRoutes
];

/** The pattern's parameters when `path` matches it. */
function matchPath(pattern: string, path: string): Record<string, string> | undefined {
	const want = pattern.split('/');
	const got = path.split('/');
	if (want.length !== got.length) return undefined;
	const params: Record<string, string> = {};
	for (const [i, part] of want.entries()) {
		const value = got[i] ?? '';
		if (!part.startsWith(':')) {
			if (part !== value) return undefined;
			continue;
		}
		try {
			params[part.slice(1)] = decodeURIComponent(value);
		} catch {
			return undefined; // malformed percent-encoding names nothing
		}
	}
	return params;
}

function preflight(): Response {
	return new Response(null, {
		status: 204,
		headers: {
			'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE',
			'access-control-allow-headers': 'Authorization, Content-Type',
			'access-control-max-age': '86400'
		}
	});
}

async function dispatch(routes: readonly Route[], deps: Deps, req: Request): Promise<Response> {
	const url = new URL(req.url);
	const matches = routes.flatMap(([method, pattern, handler]) => {
		const params = matchPath(pattern, url.pathname);
		return params ? [{ method, handler, params }] : [];
	});
	if (matches.length === 0) throw apiError('not_found', `Nothing at ${url.pathname}.`);
	const hit = matches.find((m) => m.method === req.method);
	if (!hit) {
		const allow = matches.map((m) => m.method).join(', ');
		throw apiError('method_not_allowed', `Use ${allow} here.`, { allow });
	}
	return hit.handler({ ...deps, req, url, params: hit.params });
}

export function createApp(deps: Deps, extraRoutes: readonly Route[] = []) {
	const routes = [...ROUTES, ...extraRoutes];
	return {
		async fetch(req: Request): Promise<Response> {
			const origin = req.headers.get('origin');
			const allowed = origin === null || deps.config.allowedOrigins.includes(origin);
			let res: Response;
			try {
				if (!allowed)
					throw apiError('origin_not_allowed', `Pages from ${origin} may not use this server.`);
				res = req.method === 'OPTIONS' ? preflight() : await dispatch(routes, deps, req);
			} catch (error) {
				res = errorResponse(error);
			}
			res.headers.set('cache-control', 'no-store');
			res.headers.set('vary', 'Origin');
			if (origin !== null && allowed) res.headers.set('access-control-allow-origin', origin);
			return res;
		}
	};
}

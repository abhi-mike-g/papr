// Server settings, all from the environment (FR-144). A bad value stops startup
// by name: a server that silently falls back to a default is a server whose
// owner believes something untrue about it.
import { join } from 'node:path';

export interface Config {
	/** Interface to listen on. Local by default; a reverse proxy (Caddy) faces the internet. */
	host: string;
	port: number;
	dbPath: string;
	/** Exact `Origin` values whose pages may call this server. Empty: no browser may. */
	allowedOrigins: string[];
	/** False closes the server to new profiles; existing ones are unaffected. */
	newProfiles: boolean;
}

type Env = Record<string, string | undefined>;

function port(raw: string | undefined): number {
	if (raw === undefined) return 8787;
	const n = Number(raw);
	if (!/^\d+$/.test(raw) || n > 65535)
		throw new Error(`PORT must be a number from 0 to 65535, got "${raw}"`);
	return n;
}

/** Browsers send scheme://host[:port] and nothing else, so anything more would never match. */
function origin(raw: string): string {
	if (URL.canParse(raw) && /^https?:/.test(raw) && new URL(raw).origin === raw) return raw;
	throw new Error(
		`ALLOWED_ORIGINS must list exact origins such as https://papr.example (no path, no trailing slash, no *), got "${raw}"`
	);
}

function openOrClosed(raw: string | undefined): boolean {
	if (raw === undefined || raw === 'open') return true;
	if (raw === 'closed') return false;
	throw new Error(`NEW_PROFILES must be "open" or "closed", got "${raw}"`);
}

export function loadConfig(env: Env): Config {
	return {
		host: env.HOST ?? '127.0.0.1',
		port: port(env.PORT),
		dbPath: env.DB_PATH ?? join(import.meta.dir, 'data', 'papr-sync.sqlite'),
		allowedOrigins: (env.ALLOWED_ORIGINS ?? '')
			.split(',')
			.map((o) => o.trim())
			.filter((o) => o !== '')
			.map(origin),
		newProfiles: openOrClosed(env.NEW_PROFILES)
	};
}

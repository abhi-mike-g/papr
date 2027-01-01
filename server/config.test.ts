import { describe, expect, test } from 'bun:test';
import { loadConfig } from './config';

describe('loadConfig (FR-144)', () => {
	test('defaults are safe: local interface only, no browser origin allowed', () => {
		const c = loadConfig({});
		expect(c.host).toBe('127.0.0.1');
		expect(c.port).toBe(8787);
		expect(c.allowedOrigins).toEqual([]);
		expect(c.dbPath).toEndWith('server/data/papr-sync.sqlite');
	});

	test('reads a comma-separated origin list, ignoring spaces and empty entries', () => {
		const c = loadConfig({ ALLOWED_ORIGINS: 'https://papr.example, http://localhost:5173,' });
		expect(c.allowedOrigins).toEqual(['https://papr.example', 'http://localhost:5173']);
	});

	test.each(['https://papr.example/', 'https://papr.example/app', '*', 'papr.example', 'null'])(
		'refuses an origin that could never match a browser Origin header: %s',
		(origin) => {
			expect(() => loadConfig({ ALLOWED_ORIGINS: origin })).toThrow(/ALLOWED_ORIGINS/);
		}
	);

	test.each(['', 'abc', '-1', '70000', '80.5'])('refuses PORT=%p by name', (port) => {
		expect(() => loadConfig({ PORT: port })).toThrow(/PORT/);
	});

	test('PORT=0 is allowed (the system picks a free port)', () => {
		expect(loadConfig({ PORT: '0' }).port).toBe(0);
	});
});

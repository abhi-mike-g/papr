import { afterEach, beforeEach, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let dir: string;
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'papr-sync-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const spawn = (env: Record<string, string>) =>
	Bun.spawn(['bun', join(import.meta.dir, 'main.ts')], {
		env: { ...process.env, DB_PATH: join(dir, 'sync.sqlite'), ...env },
		stdout: 'pipe',
		stderr: 'pipe'
	});

/** The address the server prints once it is ready. */
async function addressOf(proc: ReturnType<typeof spawn>): Promise<string> {
	const reader = proc.stdout.getReader();
	const { value } = await reader.read();
	reader.releaseLock();
	const url = /http:\/\/\S+/.exec(new TextDecoder().decode(value))?.[0];
	if (!url) throw new Error('the server printed no address');
	return url;
}

test('the real process serves over HTTP and stops cleanly on SIGTERM', async () => {
	const proc = spawn({ PORT: '0' });
	const url = await addressOf(proc);
	expect(url).toStartWith('http://127.0.0.1:');
	expect((await fetch(`${url}/v1/health`)).status).toBe(200);
	proc.kill('SIGTERM');
	expect(await proc.exited).toBe(0);
});

test('a bad setting stops startup with its name, not a stack trace', async () => {
	const proc = spawn({ PORT: 'abc' });
	expect(await proc.exited).toBe(1);
	const err = await new Response(proc.stderr).text();
	expect(err).toContain('PORT');
	expect(err).not.toContain('at loadConfig');
});

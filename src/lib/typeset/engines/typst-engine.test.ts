// @vitest-environment jsdom
// CompilerEngine conformance for the Typst engine (DR-005): compile resolves
// the seam's CompileOutput from worker replies, status callbacks bracket the
// compile, concurrent requests route by id, dispose terminates. The worker
// itself is mocked — its protocol is what's under test.
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
	interface Wire {
		id: number;
		entry: string;
		files: [string, string][];
		format: string;
	}
	const instances: FakeWorker[] = [];
	class FakeWorker {
		onmessage: ((event: { data: unknown }) => void) | null = null;
		posted: Wire[] = [];
		terminated = false;
		constructor() {
			instances.push(this);
		}
		postMessage(request: Wire) {
			this.posted.push(request);
			// Default echo: succeed with an svg naming the entry.
			queueMicrotask(() => {
				this.onmessage?.({
					data: {
						kind: 'result',
						id: request.id,
						ok: true,
						svg: `<svg data-entry="${request.entry}"/>`,
						diagnostics: []
					}
				});
			});
		}
		terminate() {
			this.terminated = true;
		}
	}
	return { instances, FakeWorker };
});

vi.mock('../../../workers/typst-worker?worker', () => ({ default: mocks.FakeWorker }));

import { createTypstEngine } from './typst-engine';
import type { EngineStatus } from '../engine';

afterEach(() => {
	mocks.instances.length = 0;
});

describe('typst engine conformance (FR-051/052, DR-005)', () => {
	it('compiles entry+vfs through the worker and returns CompileOutput', async () => {
		const engine = createTypstEngine();
		expect(engine.id).toBe('typst');

		const vfs = new Map([
			['/main.typ', '#include "/ch.typ"'],
			['/ch.typ', 'hello']
		]);
		const out = await engine.compile('/main.typ', vfs, 'svg');

		expect(out.ok).toBe(true);
		expect(out.svg).toContain('/main.typ');
		expect(out.diagnostics).toEqual([]);

		// The full VFS crossed the wire (FR-052 multi-file).
		const wire = mocks.instances[0].posted[0];
		expect(wire.files).toEqual([...vfs.entries()]);
		expect(wire.format).toBe('svg');
	});

	it('brackets each compile with compiling → idle status', async () => {
		const statuses: EngineStatus[] = [];
		const engine = createTypstEngine({ onStatus: (s) => statuses.push(s) });
		await engine.compile('/main.typ', new Map([['/main.typ', 'x']]));
		expect(statuses.map((s) => s.kind)).toEqual(['compiling', 'idle']);
	});

	it('routes concurrent compiles by id — replies cannot cross', async () => {
		const engine = createTypstEngine();
		const [a, b] = await Promise.all([
			engine.compile('/a.typ', new Map([['/a.typ', 'a']])),
			engine.compile('/b.typ', new Map([['/b.typ', 'b']]))
		]);
		expect(a.svg).toContain('/a.typ');
		expect(b.svg).toContain('/b.typ');
	});

	it('surfaces worker diagnostics as CompileOutput diagnostics', async () => {
		const engine = createTypstEngine();
		const worker = mocks.instances[0];
		worker.postMessage = (request) => {
			queueMicrotask(() => {
				worker.onmessage?.({
					data: {
						kind: 'result',
						id: request.id,
						ok: false,
						diagnostics: [
							{ severity: 'error', message: 'expected expression', file: '/main.typ', range: '1:1' }
						]
					}
				});
			});
		};
		const out = await engine.compile('/main.typ', new Map([['/main.typ', '#let x =']]));
		expect(out.ok).toBe(false);
		expect(out.svg).toBeUndefined();
		expect(out.diagnostics[0]).toMatchObject({ severity: 'error', file: '/main.typ' });
	});

	it('dispose terminates the worker', () => {
		const engine = createTypstEngine();
		engine.dispose();
		expect(mocks.instances[0].terminated).toBe(true);
	});

	/** A worker that never answers — only a crash or dispose can end the wait. */
	function silentEngine() {
		const engine = createTypstEngine();
		const worker = mocks.instances[0] as unknown as {
			postMessage: (request: unknown) => void;
			onerror: (() => void) | null;
		};
		worker.postMessage = () => {};
		return { engine, worker };
	}

	it('a worker crash fails the waiting compile readably instead of hanging it', async () => {
		const { engine, worker } = silentEngine();
		const compile = engine.compile('/main.typ', new Map([['/main.typ', 'x']]));
		worker.onerror?.();
		const out = await compile;
		expect(out.ok).toBe(false);
		expect(out.diagnostics).toEqual([
			{ severity: 'error', message: expect.stringContaining('stopped unexpectedly') }
		]);
	});

	it('dispose settles a compile still in flight (no caller left waiting forever)', async () => {
		const { engine } = silentEngine();
		const compile = engine.compile('/main.typ', new Map([['/main.typ', 'x']]), 'pdf');
		engine.dispose();
		// Deliberate, so no diagnostic — just a failed compile the caller can drop.
		await expect(compile).resolves.toEqual({
			ok: false,
			svg: undefined,
			pdf: undefined,
			diagnostics: []
		});
	});
});

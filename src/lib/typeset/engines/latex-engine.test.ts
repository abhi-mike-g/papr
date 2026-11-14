// @vitest-environment jsdom
// FR-054/055/056: latex-engine CompilerEngine conformance against a mock
// worker + a fake Service Worker container — protocol shape, driver setting,
// status forwarding, offline-miss merging, dispose.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EngineStatus, TypesetDiagnostic } from '../engine';

const harness = vi.hoisted(() => {
	class MockWorker {
		onmessage: ((event: { data: unknown }) => void) | null = null;
		posted: unknown[] = [];
		terminated = false;
		postMessage(message: unknown): void {
			this.posted.push(message);
		}
		terminate(): void {
			this.terminated = true;
		}
	}
	return { MockWorker, workers: [] as InstanceType<typeof MockWorker>[], getSetting: vi.fn() };
});

vi.mock('../../../workers/latex-worker?worker', () => ({
	default: class extends harness.MockWorker {
		constructor() {
			super();
			harness.workers.push(this);
		}
	}
}));

vi.mock('$lib/persistence/settings-repo', () => ({ getSetting: harness.getSetting }));

import { createLatexEngine } from './latex-engine';

class FakeSwContainer extends EventTarget {
	controller: object | null = {};
	ready = Promise.resolve({} as ServiceWorkerRegistration);
}

let swContainer: FakeSwContainer;

beforeEach(() => {
	harness.workers.length = 0;
	harness.getSetting.mockImplementation(async (_key: string, fallback: unknown) => fallback);
	swContainer = new FakeSwContainer();
	Object.defineProperty(window.navigator, 'serviceWorker', {
		value: swContainer,
		configurable: true
	});
});

function lastWorker() {
	const worker = harness.workers.at(-1);
	if (!worker) throw new Error('engine spawned no worker');
	return worker;
}

interface PostedCompile {
	id: number;
	entry: string;
	files: [string, string][];
	driver: string;
}

describe('createLatexEngine (CompilerEngine conformance)', () => {
	it('posts the compile request and maps the worker result', async () => {
		const statuses: EngineStatus[] = [];
		const engine = createLatexEngine({ onStatus: (s) => statuses.push(s) });
		const worker = lastWorker();

		const vfs = new Map([['/main.tex', '\\documentclass{article}']]);
		const compilePromise = engine.compile('/main.tex', vfs);
		await vi.waitFor(() => expect(worker.posted).toHaveLength(1));
		const posted = worker.posted[0] as PostedCompile;
		expect(posted).toMatchObject({
			id: 1,
			entry: '/main.tex',
			driver: 'xetex',
			files: [['/main.tex', '\\documentclass{article}']]
		});

		worker.onmessage?.({ data: { kind: 'status', status: { kind: 'compiling', pass: 2 } } });
		const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46]);
		worker.onmessage?.({
			data: { kind: 'result', id: 1, ok: true, pdf, diagnostics: [], missingFiles: [] }
		});

		const output = await compilePromise;
		expect(output.ok).toBe(true);
		expect(output.pdf).toBe(pdf);
		expect(statuses).toContainEqual({ kind: 'compiling', pass: 2 });
		expect(statuses.at(-1)).toEqual({ kind: 'idle' });
		expect(engine.id).toBe('latex');
	});

	it('honours the PdfTeX driver setting (FR-055: PdfTeX available)', async () => {
		harness.getSetting.mockResolvedValue('pdftex');
		const engine = createLatexEngine();
		const worker = lastWorker();
		const compilePromise = engine.compile('/main.tex', new Map([['/main.tex', 'x']]));
		await vi.waitFor(() => expect(worker.posted).toHaveLength(1));
		expect((worker.posted[0] as PostedCompile).driver).toBe('pdftex');
		worker.onmessage?.({
			data: { kind: 'result', id: 1, ok: false, diagnostics: [], missingFiles: [] }
		});
		await compilePromise;
	});

	it('merges resolver offline-miss events into package-named diagnostics', async () => {
		const statuses: EngineStatus[] = [];
		const engine = createLatexEngine({ onStatus: (s) => statuses.push(s) });
		const worker = lastWorker();
		const compilePromise = engine.compile('/main.tex', new Map([['/main.tex', 'x']]));
		await vi.waitFor(() => expect(worker.posted).toHaveLength(1));

		// The /papr-tex/ SW reports the fetch attempt, then the offline miss.
		swContainer.dispatchEvent(
			new MessageEvent('message', {
				data: { type: 'papr-tex', kind: 'fetching', name: 'tikz.sty' }
			})
		);
		swContainer.dispatchEvent(
			new MessageEvent('message', {
				data: { type: 'papr-tex', kind: 'offline-miss', name: 'tikz.sty' }
			})
		);
		worker.onmessage?.({
			data: {
				kind: 'result',
				id: 1,
				ok: false,
				diagnostics: [
					{ severity: 'error', message: "LaTeX Error: File `tikz.sty' not found." }
				] satisfies TypesetDiagnostic[],
				missingFiles: ['tikz.sty']
			}
		});

		const output = await compilePromise;
		expect(statuses).toContainEqual({ kind: 'fetching-package', name: 'tikz' });
		const named = output.diagnostics.find((d) => d.pkg === 'tikz');
		expect(named?.message).toContain("package 'tikz' unavailable offline");
	});

	it('a genuinely missing package without an offline event stays a plain error', async () => {
		const engine = createLatexEngine();
		const worker = lastWorker();
		const compilePromise = engine.compile('/main.tex', new Map([['/main.tex', 'x']]));
		await vi.waitFor(() => expect(worker.posted).toHaveLength(1));
		worker.onmessage?.({
			data: {
				kind: 'result',
				id: 1,
				ok: false,
				diagnostics: [
					{ severity: 'error', message: "LaTeX Error: File `paprmissing.sty' not found." }
				],
				missingFiles: ['paprmissing.sty']
			}
		});
		const output = await compilePromise;
		expect(output.diagnostics).toHaveLength(1);
		expect(output.diagnostics[0].pkg).toBeUndefined();
	});

	it('dispose terminates the worker and stops listening to the SW', async () => {
		const statuses: EngineStatus[] = [];
		const engine = createLatexEngine({ onStatus: (s) => statuses.push(s) });
		const worker = lastWorker();
		engine.dispose();
		expect(worker.terminated).toBe(true);
		swContainer.dispatchEvent(
			new MessageEvent('message', {
				data: { type: 'papr-tex', kind: 'fetching', name: 'tikz.sty' }
			})
		);
		expect(statuses).toEqual([]);
	});

	it('a worker crash fails the waiting compile readably instead of hanging it', async () => {
		const engine = createLatexEngine();
		const compile = engine.compile('/main.tex', new Map([['/main.tex', 'x']]));
		const worker = lastWorker() as unknown as { posted: unknown[]; onerror: (() => void) | null };
		await vi.waitFor(() => expect(worker.posted).toHaveLength(1));
		worker.onerror?.();
		const out = await compile;
		expect(out.ok).toBe(false);
		expect(out.diagnostics).toEqual([
			{ severity: 'error', message: expect.stringContaining('stopped unexpectedly') }
		]);
	});

	it('dispose settles a compile still in flight (no caller left waiting forever)', async () => {
		const engine = createLatexEngine();
		const compile = engine.compile('/main.tex', new Map([['/main.tex', 'x']]));
		await vi.waitFor(() => expect(lastWorker().posted).toHaveLength(1));
		engine.dispose();
		await expect(compile).resolves.toEqual({ ok: false, pdf: undefined, diagnostics: [] });
	});
});

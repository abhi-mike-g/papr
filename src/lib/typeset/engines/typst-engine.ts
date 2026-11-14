// Typst behind the CompilerEngine seam (FR-051, DR-005). This module is a
// lazy boundary (NFR-01): only ever import()'d via loadEngine — the worker it
// spawns pulls the ~28 MB compiler wasm, so nothing here may be statically
// imported from main-bundle code.
import TypstWorker from '../../../workers/typst-worker?worker';
import type {
	CompileFormat,
	CompileOutput,
	CompilerEngine,
	EngineFactoryOptions,
	TypesetDiagnostic
} from '../engine';

interface WorkerResult {
	kind: 'result';
	id: number;
	ok: boolean;
	svg?: string;
	pdf?: Uint8Array;
	diagnostics: TypesetDiagnostic[];
}

interface WorkerStatus {
	kind: 'status';
	status: { kind: 'booting'; label: string };
}

export function createTypstEngine(options: EngineFactoryOptions = {}): CompilerEngine {
	const worker = new TypstWorker();
	let seq = 0;
	const pending = new Map<number, (result: WorkerResult) => void>();

	worker.onmessage = (event: MessageEvent<WorkerResult | WorkerStatus>) => {
		const data = event.data;
		if (data.kind === 'status') {
			options.onStatus?.(data.status);
			return;
		}
		const resolve = pending.get(data.id);
		pending.delete(data.id);
		resolve?.(data);
	};

	// A worker that crashes, fails to load, or is terminated answers nothing —
	// settle whatever is waiting, or the caller hangs (a PDF export would sit on
	// "Exporting…" forever). `compile` never rejects, so this resolves as a
	// failed compile: with a readable diagnostic for a crash, silently for a
	// deliberate dispose.
	function settlePending(message?: string) {
		const waiting = [...pending];
		pending.clear();
		for (const [id, resolve] of waiting) {
			resolve({
				kind: 'result',
				id,
				ok: false,
				diagnostics: message ? [{ severity: 'error', message }] : []
			});
		}
	}
	const onCrash = () =>
		settlePending('The Typst engine stopped unexpectedly. Reload to try again.');
	worker.onerror = onCrash;
	worker.onmessageerror = onCrash;

	return {
		id: 'typst',
		async compile(
			entry: string,
			vfs: ReadonlyMap<string, string>,
			format: CompileFormat = 'svg'
		): Promise<CompileOutput> {
			const id = ++seq;
			options.onStatus?.({ kind: 'compiling' });
			const result = await new Promise<WorkerResult>((resolve) => {
				pending.set(id, resolve);
				worker.postMessage({ id, entry, files: [...vfs.entries()], format });
			});
			options.onStatus?.({ kind: 'idle' });
			return {
				ok: result.ok,
				svg: result.svg,
				pdf: result.pdf,
				diagnostics: result.diagnostics
			};
		},
		dispose() {
			worker.terminate();
			settlePending();
		}
	};
}

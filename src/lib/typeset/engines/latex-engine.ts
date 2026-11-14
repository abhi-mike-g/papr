// LaTeX behind the CompilerEngine seam (FR-054/055/056, DR-005/009/011).
// Like typst-engine this module is a lazy boundary (NFR-01): only ever
// import()'d via loadEngine — spawning the worker pulls the busytex engine
// (~32.5 MB wasm + ~90.8 MB core, one-time download with progress), so
// nothing here may be statically imported from main-bundle code. A
// Typst-only user never downloads any of it (DR-009).
import LatexWorker from '../../../workers/latex-worker?worker';
import { getSetting } from '$lib/persistence/settings-repo';
import { DEFAULT_LATEX_DRIVER, SETTING_LATEX_DRIVER, type LatexDriver } from '../latex/constants';
import type {
	CompileFormat,
	CompileOutput,
	CompilerEngine,
	EngineFactoryOptions,
	EngineStatus,
	TypesetDiagnostic
} from '../engine';

interface WorkerResult {
	kind: 'result';
	id: number;
	ok: boolean;
	pdf?: Uint8Array;
	diagnostics: TypesetDiagnostic[];
	/** Files TeX reported missing — cross-referenced with resolver events. */
	missingFiles: string[];
}

interface WorkerStatus {
	kind: 'status';
	status: EngineStatus;
}

/** `tikz.sty` → `tikz` — diagnostics name the package, not the file. */
function packageStem(file: string): string {
	return file.replace(/\.(sty|cls|tex|def|ltx|fd)$/i, '');
}

export function createLatexEngine(options: EngineFactoryOptions = {}): CompilerEngine {
	const worker = new LatexWorker();
	let seq = 0;
	const pending = new Map<number, (result: WorkerResult) => void>();

	// Package misses the /papr-tex/ Service Worker reported as offline during
	// the current compile (FR-056 tier 4) — they upgrade the engine's plain
	// "File not found" into the package-named offline diagnostic (FR-058
	// shape, rendered by the preview with "Retry when online").
	const offlineMisses = new Set<string>();
	const swContainer = 'serviceWorker' in navigator ? navigator.serviceWorker : null;
	const onSwMessage = (event: MessageEvent) => {
		const data = event.data as { type?: string; kind?: string; name?: string } | null;
		if (!data || data.type !== 'papr-tex' || !data.name) return;
		if (data.kind === 'fetching') {
			options.onStatus?.({ kind: 'fetching-package', name: packageStem(data.name) });
		} else if (data.kind === 'offline-miss') {
			offlineMisses.add(data.name);
		}
	};
	swContainer?.addEventListener('message', onSwMessage);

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
				diagnostics: message ? [{ severity: 'error', message }] : [],
				missingFiles: []
			});
		}
	}
	const onCrash = () =>
		settlePending('The LaTeX engine stopped unexpectedly. Reload to try again.');
	worker.onerror = onCrash;
	worker.onmessageerror = onCrash;

	// The engine's package XHRs are only intercepted once this page is
	// controlled by the Service Worker — on the very first visit that takes a
	// registration + claim round-trip. Best-effort with a timeout: a core-only
	// document compiles fine without the resolver.
	let resolverReady: Promise<void> | null = null;
	function ensureResolverReady(): Promise<void> {
		if (!swContainer) return Promise.resolve();
		resolverReady ??= new Promise<void>((resolve) => {
			const timer = setTimeout(done, 3000);
			function done() {
				clearTimeout(timer);
				swContainer?.removeEventListener('controllerchange', done);
				resolve();
			}
			void swContainer.ready.then(() => {
				if (swContainer.controller) done();
				else swContainer.addEventListener('controllerchange', done);
			});
		});
		return resolverReady;
	}

	return {
		id: 'latex',
		async compile(
			entry: string,
			vfs: ReadonlyMap<string, string>,
			format: CompileFormat = 'pdf'
		): Promise<CompileOutput> {
			// LaTeX's native output is always PDF (DR-005) — the preview embeds
			// it directly, so the requested format needs no branching here.
			void format;
			await ensureResolverReady();
			const driver = await getSetting<LatexDriver>(SETTING_LATEX_DRIVER, DEFAULT_LATEX_DRIVER);
			offlineMisses.clear();
			const id = ++seq;
			const result = await new Promise<WorkerResult>((resolve) => {
				pending.set(id, resolve);
				worker.postMessage({ id, entry, files: [...vfs.entries()], driver });
			});
			options.onStatus?.({ kind: 'idle' });

			const diagnostics = [...result.diagnostics];
			for (const file of result.missingFiles) {
				if (offlineMisses.has(file)) {
					const pkg = packageStem(file);
					diagnostics.push({
						severity: 'error',
						pkg,
						message: `package '${pkg}' unavailable offline`
					});
				}
			}
			return { ok: result.ok, pdf: result.pdf, diagnostics };
		},
		dispose() {
			swContainer?.removeEventListener('message', onSwMessage);
			worker.terminate();
			settlePending();
		}
	};
}

/// <reference lib="webworker" />
// FR-055: LaTeX compiles OFF the main thread (DR-005, NFR-02) by driving the
// UNMODIFIED texlyre-busytex pipeline — loaded from the synced /busytex/
// assets, never a fork (DR-011). busytex_pipeline.js is a CLASSIC script: the
// production build runs this worker as an iife (classic) worker so importScripts
// loads it, but `bun dev` serves it as an ES-module worker (importScripts
// doesn't exist there) — so the loader is context-agnostic (loadClassicScript).
// Both paths evaluate the pipeline UNCHANGED in the worker global scope.
//
// Heavy loading happens here, lazily: constructing the pipeline starts the
// one-time engine download (busytex.wasm ~32.5 MB + texlive-basic ~90.8 MB),
// whose progress the file-packager reports through the print stream; after
// the first use emscripten's EM_PRELOAD_CACHE (IndexedDB) makes boots
// network-free — the documented SOLE IndexedDB exception to the OPFS-blob
// rule (DR-011). Package misses resolve via the remoteEndpoint sync-XHR seam
// against the /papr-tex/ Service Worker route (FR-056).
import {
	extractMissingFiles,
	parsePrintLine,
	parseTexDiagnostics
} from '../lib/typeset/latex/latex-log';
import {
	BUSYTEX_BASE,
	BUSYTEX_DRIVERS,
	PAPR_TEX_ROUTE,
	type LatexDriver
} from '../lib/typeset/latex/constants';
import type { TypesetDiagnostic } from '../lib/typeset/engine';

/** Shape of the unmodified busytex pipeline this worker drives (see
 *  static/busytex/busytex_pipeline.js — synced, gitignored). */
declare class BusytexPipeline {
	static ScriptLoaderWorker: unknown;
	Module: Promise<BusytexModule> | null;
	constructor(
		busytex_js: string,
		busytex_wasm: string,
		data_packages_js: string[],
		preload_data_packages_js: string[],
		texmf_local: string[],
		print: (msg: string) => void,
		on_initialized: (versions: unknown) => void,
		preload: boolean,
		script_loader: unknown
	);
	compile(
		files: { path: string; contents: string | null }[],
		main_tex_path: string,
		bibtex: boolean | null,
		makeindex: boolean | null,
		rerun: string | boolean | null,
		verbose: string,
		driver: string,
		data_packages_js: string[],
		remote_endpoint: string
	): Promise<BusytexResult>;
}

interface BusytexModule {
	kpse_remote_clear?: () => void;
}

interface BusytexResult {
	pdf: Uint8Array | null;
	log: string;
	exit_code: number;
}

interface CompileRequest {
	id: number;
	entry: string;
	files: [string, string][];
	driver: LatexDriver;
}

const DOWNLOAD_LABEL = 'Downloading LaTeX core (~123 MB, one time)…';

let pipeline: BusytexPipeline | null = null;
let compiling = false;
let currentPass = 0;

function postStatus(status: unknown): void {
	self.postMessage({ kind: 'status', status });
}

function onPrint(line: string): void {
	const signal = parsePrintLine(line);
	if (!signal) return;
	if (signal.kind === 'download-progress') {
		postStatus({
			kind: 'booting',
			label: DOWNLOAD_LABEL,
			progress: signal.total > 0 ? signal.loaded / signal.total : undefined
		});
	} else if (signal.kind === 'tex-pass' && compiling) {
		currentPass += 1;
		postStatus({ kind: 'compiling', pass: currentPass });
	}
	// 'assemble' (xdvipdfmx) rides under the last pass — it is fast and a
	// separate affordance would only flicker.
}

/**
 * Load a CLASSIC script into the worker global scope, working in BOTH worker
 * types (production iife worker vs `bun dev` module worker). importScripts is a
 * WorkerGlobalScope method present in BOTH — but in a MODULE worker calling it
 * throws "Module scripts don't support importScripts()", so a `typeof` check
 * can't tell the two apart. Try it (the production/iife path); on failure (dev's
 * module worker) fetch the classic source and run it via INDIRECT eval, which —
 * like importScripts — evaluates the script in the global scope (defining
 * `BusytexPipeline` on `self`). The vendor pipeline stays UNMODIFIED (DR-011);
 * the eval branch is only ever reached in dev.
 */
async function loadClassicScript(url: string): Promise<void> {
	try {
		importScripts(url);
		return;
	} catch {
		const source = await (await fetch(url)).text();
		(0, eval)(source);
	}
}

async function ensurePipeline(): Promise<BusytexPipeline> {
	if (pipeline) return pipeline;
	await loadClassicScript(`${BUSYTEX_BASE}busytex_pipeline.js`);
	postStatus({ kind: 'booting', label: DOWNLOAD_LABEL });
	pipeline = new BusytexPipeline(
		`${BUSYTEX_BASE}busytex.js`,
		`${BUSYTEX_BASE}busytex.wasm`,
		[`${BUSYTEX_BASE}texlive-basic.js`],
		[`${BUSYTEX_BASE}texlive-basic.js`],
		[],
		onPrint,
		() => postStatus({ kind: 'idle' }),
		true,
		// The vendor's own ScriptLoaderWorker is bare `self.importScripts`, which
		// throws in the dev module worker — so pass our context-agnostic loader
		// as the pipeline's script_loader (a documented constructor param, not a
		// fork). It loads the data packages (busytex.js, texlive-basic.js) the
		// same way in both worker types.
		loadClassicScript
	);
	return pipeline;
}

function failure(id: number, diagnostics: TypesetDiagnostic[], log = ''): void {
	self.postMessage({ kind: 'result', id, ok: false, diagnostics, missingFiles: [], log });
}

async function handleCompile(request: CompileRequest): Promise<void> {
	let engine: BusytexPipeline;
	try {
		engine = await ensurePipeline();
	} catch (error) {
		failure(request.id, [
			{
				severity: 'error',
				message: `The LaTeX engine failed to load (${String(error)}). Reload to try again.`
			}
		]);
		return;
	}

	compiling = true;
	currentPass = 0;
	try {
		// Freshness over the session-long kpathsea miss list: cleared per
		// compile so an earlier offline miss is retried now that the store may
		// be reachable ("retry when online", FR-058 shape). Registered HITS
		// survive — they live as files the lookup re-stats.
		const module = engine.Module ? await engine.Module : null;
		module?.kpse_remote_clear?.();

		// The mode's VFS uses absolute-ish '/name' paths; the pipeline mounts
		// them under its own project dir — feed it relative paths.
		const files = request.files.map(([path, contents]) => ({
			path: path.replace(/^\//, ''),
			contents
		}));
		const entry = request.entry.replace(/^\//, '');

		const result = await engine.compile(
			files,
			entry,
			null,
			null,
			null,
			'silent',
			BUSYTEX_DRIVERS[request.driver] ?? BUSYTEX_DRIVERS.xetex,
			[],
			PAPR_TEX_ROUTE
		);

		const log = result.log ?? '';
		const ok = result.exit_code === 0 && result.pdf != null;
		const diagnostics = parseTexDiagnostics(log);
		if (!ok && !diagnostics.some((d) => d.severity === 'error')) {
			diagnostics.push({
				severity: 'error',
				message: `LaTeX compile failed (exit ${result.exit_code}).`
			});
		}
		const missingFiles = extractMissingFiles(log);

		if (ok && result.pdf) {
			const pdf = result.pdf;
			self.postMessage(
				{ kind: 'result', id: request.id, ok: true, pdf, diagnostics, missingFiles, log: '' },
				[pdf.buffer as ArrayBuffer]
			);
		} else {
			self.postMessage({
				kind: 'result',
				id: request.id,
				ok: false,
				diagnostics,
				missingFiles,
				log: ''
			});
		}
	} catch (error) {
		// Engine-level failure — report readably, never crash the preview
		// (FR-051 pattern shared across engines).
		failure(request.id, [
			{ severity: 'error', message: error instanceof Error ? error.message : String(error) }
		]);
	} finally {
		compiling = false;
	}
}

self.onmessage = (event: MessageEvent<CompileRequest>) => {
	void handleCompile(event.data);
};

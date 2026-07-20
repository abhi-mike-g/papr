// FR-057: reproducible builder for papr's LaTeX distribution artifacts —
// BOTH the core pack (the /busytex/ runtime subset, precompressed + manifest)
// and the long-tail static store ({kpseFormat}/{filename}, precompressed +
// manifest), pinned to TL_VERSION. Pieces live in scripts/tex-store/
// (corpus, recorder, fetcher, store-layout) and are unit-tested there.
//
// ── WHERE THE FULL BUILD RUNS ────────────────────────────────────────────
// NOT on the 8 GB dev box (see CLAUDE.md testing notes): the `record` step
// boots the full busytex engine repeatedly and the fetch step wants a
// complete TeX Live 2026 texmf-dist tree (~5 GB). Run it on a beefier
// machine or CI at release prep:
//
//   1. bun scripts/sync-busytex-assets.ts            # engine assets (pinned)
//   2. Obtain a TeX Live 2026 texmf-dist matching versions.txt, e.g.
//      an install-tl scheme-full install, or the historic tlnet mirror.
//   3. PAPR_TEX_FULL_BUILD=1 bun scripts/build-tex-core.ts record \
//        --texmf /path/to/texlive/2026                # corpus → request log
//   4. bun scripts/build-tex-core.ts emit-store \
//        --texmf /path/to/texlive/2026                # log → dist-tex-store/
//   5. bun scripts/build-tex-core.ts emit-core        # → dist-tex-core/
//
// ── PUBLICATION ──────────────────────────────────────────────────────────
// dist-tex-store/ is plain static files — host it anywhere (GitHub Pages,
// any CDN). The host must serve real 404s for missing paths (no SPA
// fallback; the runtime resolver rejects HTML anyway) and should honour the
// precompressed .gz/.br siblings. dist-tex-core/ can replace/mirror the
// /busytex/ assets. After publishing, flip papr's default endpoint:
// DEFAULT_TEX_STORE_ENDPOINT in src/lib/typeset/latex/constants.ts → the
// published store URL (users can override via the latex.storeEndpoint
// setting, FR-056). Dev and e2e keep using the local fixture
// (scripts/make-tex-store-fixture.ts) either way.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { CORPUS } from './tex-store/corpus';
import { fetchClosure, indexTexmfTree } from './tex-store/fetcher';
import { mergeRequestLogs, parseCorePackages, storeCandidates } from './tex-store/recorder';
import { planCorePack, planStore, type PlannedFile } from './tex-store/store-layout';
import { TL_VERSION } from '../src/lib/typeset/latex/constants';

const root = join(import.meta.dir, '..');
const busytexDir = join(root, 'static', 'busytex');
const requestLogPath = join(root, 'vendor', 'tex-request-log.txt');
const storeOut = join(root, 'dist-tex-store');
const coreOut = join(root, 'dist-tex-core');

const CORE_RUNTIME_FILES = [
	'busytex.js',
	'busytex.wasm',
	'busytex_pipeline.js',
	'busytex_worker.js',
	'texlive-basic.js',
	'texlive-basic.data',
	'versions.txt'
];

function argValue(flag: string): string | null {
	const index = process.argv.indexOf(flag);
	return index !== -1 ? (process.argv[index + 1] ?? null) : null;
}

function writePlan(outDir: string, plan: PlannedFile[]): void {
	for (const file of plan) {
		const path = join(outDir, file.path);
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, file.bytes);
	}
	console.log(`build-tex-core: wrote ${plan.length} files → ${outDir}`);
}

function requireTexmf(): string {
	const texmf = argValue('--texmf');
	if (!texmf || !existsSync(texmf)) {
		console.error('build-tex-core: --texmf /path/to/texlive/<year> is required and must exist');
		process.exit(1);
	}
	return texmf;
}

/**
 * `record`: compile the corpus in a real browser against a recording server
 * and append every engine request to vendor/tex-request-log.txt. Both
 * drivers run — XeTeX and pdfTeX request different support files.
 */
async function record(): Promise<void> {
	if (process.env.PAPR_TEX_FULL_BUILD !== '1') {
		console.error(
			'build-tex-core record: refusing to run — this boots the full LaTeX engine\n' +
				'repeatedly and needs a complete texmf tree. Set PAPR_TEX_FULL_BUILD=1 on a\n' +
				'machine that can afford it (see the header of this script).'
		);
		process.exit(1);
	}
	const texmf = requireTexmf();
	const index = indexTexmfTree(texmf);
	const logLines: string[] = [`# recorded ${new Date().toISOString()} (tl ${TL_VERSION})`];

	const server = Bun.serve({
		port: 0,
		fetch(request) {
			const url = new URL(request.url);
			if (url.pathname === '/') {
				return new Response(harnessHtml(), { headers: { 'Content-Type': 'text/html' } });
			}
			if (url.pathname.startsWith('/busytex/')) {
				const file = join(busytexDir, url.pathname.slice('/busytex/'.length));
				return existsSync(file)
					? new Response(Bun.file(file))
					: new Response(null, { status: 404 });
			}
			if (url.pathname.startsWith('/papr-tex/')) {
				const [format, ...rest] = url.pathname.slice('/papr-tex/'.length).split('/');
				const name = decodeURIComponent(rest.join('/'));
				logLines.push(`${format}/${name}`);
				const bytes = index.byName.get(name)
					? (fetchClosure(index, [{ format, name }]).resolved.get(`${format}/${name}`) ?? null)
					: null;
				return bytes
					? new Response(bytes, { headers: { 'Content-Type': 'application/octet-stream' } })
					: new Response(null, { status: 404 });
			}
			return new Response(null, { status: 404 });
		}
	});

	const { chromium } = await import('@playwright/test');
	const browser = await chromium.launch({ args: ['--disable-gpu', '--disable-dev-shm-usage'] });
	const page = await browser.newPage();
	await page.goto(`http://localhost:${server.port}/`);
	const results = await page.evaluate(
		(docs) =>
			(
				window as unknown as {
					__runCorpus(docs: { name: string; source: string }[]): Promise<unknown>;
				}
			).__runCorpus(docs),
		CORPUS.map(({ name, source }) => ({ name, source }))
	);
	console.log('build-tex-core record: corpus results', JSON.stringify(results));
	await browser.close();
	await server.stop();
	mkdirSync(dirname(requestLogPath), { recursive: true });
	writeFileSync(requestLogPath, logLines.join('\n') + '\n');
	console.log(`build-tex-core: recorded ${logLines.length - 1} requests → ${requestLogPath}`);
}

/** The minimal spike-style page driving the UNMODIFIED busytex_worker.js. */
function harnessHtml(): string {
	return `<!doctype html><meta charset="utf-8"><script>
window.__runCorpus = (docs) => new Promise((done) => {
	const worker = new Worker('/busytex/busytex_worker.js');
	const results = [];
	let pending = null;
	const drivers = ['xetex_bibtex8_dvipdfmx', 'pdftex_bibtex8'];
	const queue = docs.flatMap((doc) => drivers.map((driver) => ({ doc, driver })));
	const next = () => {
		const job = queue.shift();
		if (!job) { done(results); return; }
		pending = job;
		worker.postMessage({
			files: [{ path: job.doc.name + '.tex', contents: job.doc.source }],
			main_tex_path: job.doc.name + '.tex',
			bibtex: false, makeindex: false, rerun: null,
			verbose: 'silent', driver: job.driver,
			remote_endpoint: '/papr-tex/'
		});
	};
	worker.onmessage = ({ data }) => {
		if (data.initialized) { next(); return; }
		if (data.pdf !== undefined || data.exception) {
			results.push({
				doc: pending.doc.name, driver: pending.driver,
				ok: !!data.pdf, exit: data.exit_code ?? -1
			});
			next();
		}
	};
	worker.postMessage({
		busytex_wasm: '/busytex/busytex.wasm', busytex_js: '/busytex/busytex.js',
		preload_data_packages_js: ['/busytex/texlive-basic.js'],
		data_packages_js: ['/busytex/texlive-basic.js'],
		texmf_local: [], preload: true, verbose: 'silent'
	});
});
</${'script'}>`;
}

/** `emit-store`: request log + texmf tree → dist-tex-store/. */
function emitStore(): void {
	const texmf = requireTexmf();
	if (!existsSync(requestLogPath)) {
		console.error(`build-tex-core emit-store: no request log at ${requestLogPath} — run record`);
		process.exit(1);
	}
	const requests = storeCandidates(mergeRequestLogs([readFileSync(requestLogPath, 'utf8')]));
	const { resolved, missing } = fetchClosure(indexTexmfTree(texmf), requests);
	if (missing.length > 0) {
		console.warn(
			`build-tex-core emit-store: ${missing.length} request(s) not in the texmf tree:\n` +
				missing.map((m) => `  ${m.format}/${m.name}`).join('\n')
		);
	}
	writePlan(storeOut, planStore(resolved, TL_VERSION));
}

/** `emit-core`: the pinned /busytex/ runtime subset → dist-tex-core/. */
function emitCore(): void {
	const runtime = new Map<string, Uint8Array>();
	for (const name of CORE_RUNTIME_FILES) {
		const path = join(busytexDir, name);
		if (!existsSync(path)) {
			console.error(`build-tex-core emit-core: missing ${path} — run sync-busytex-assets`);
			process.exit(1);
		}
		runtime.set(name, new Uint8Array(readFileSync(path)));
	}
	const corePackages = parseCorePackages(
		readFileSync(join(busytexDir, 'texlive-basic.js'), 'utf8')
	);
	writePlan(coreOut, planCorePack(runtime, TL_VERSION, corePackages));
}

const command = process.argv[2];
switch (command) {
	case 'record':
		await record();
		break;
	case 'emit-store':
		emitStore();
		break;
	case 'emit-core':
		emitCore();
		break;
	case 'all':
		await record();
		emitStore();
		emitCore();
		break;
	default:
		console.log(
			'usage: bun scripts/build-tex-core.ts <record|emit-store|emit-core|all> [--texmf DIR]'
		);
		process.exit(command ? 1 : 0);
}

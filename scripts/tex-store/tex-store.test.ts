// FR-057 store-builder pieces, fixture-tested (the full corpus build never
// runs on the dev box — see scripts/build-tex-core.ts header).
import { afterAll, describe, expect, it } from 'vitest';
import { gunzipSync, brotliDecompressSync } from 'node:zlib';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CORPUS, REQUIRED_PACKAGES } from './corpus';
import { fetchClosure, indexTexmfTree, resolveRequest } from './fetcher';
import { mergeRequestLogs, parseCorePackages, parseRequestLog, storeCandidates } from './recorder';
import { manifestFor, planCorePack, planStore } from './store-layout';

describe('corpus (FR-057 representative docs)', () => {
	it('exercises every required package', () => {
		const covered = new Set(CORPUS.flatMap((doc) => doc.packages));
		for (const pkg of REQUIRED_PACKAGES) {
			expect(covered.has(pkg), `corpus must exercise ${pkg}`).toBe(true);
			expect(
				CORPUS.some((doc) => doc.source.includes(`{${pkg}}`)),
				`some doc must \\usepackage{${pkg}}`
			).toBe(true);
		}
	});

	it('docs are well-formed and pdfTeX-safe (lmodern + T1)', () => {
		const names = new Set<string>();
		for (const doc of CORPUS) {
			expect(names.has(doc.name)).toBe(false);
			names.add(doc.name);
			expect(doc.source).toContain('\\documentclass');
			expect(doc.source).toContain('\\usepackage{lmodern}');
			expect(doc.source).toContain('\\usepackage[T1]{fontenc}');
			expect(doc.source.trimEnd().endsWith('\\end{document}')).toBe(true);
		}
	});
});

describe('recorder (request-log parsing)', () => {
	it('parses plain and JSONL lines, ignores chatter, dedupes', () => {
		const log = [
			'# recording started',
			'26/booktabs.sty',
			'26/booktabs.sty',
			'{"format":"3","name":"cmr10.tfm"}',
			'',
			'server listening on :4199',
			'{"broken json',
			'not-a-request-line',
			'26/natbib.sty'
		].join('\n');
		expect(parseRequestLog(log)).toEqual([
			{ format: '26', name: 'booktabs.sty' },
			{ format: '26', name: 'natbib.sty' },
			{ format: '3', name: 'cmr10.tfm' }
		]);
	});

	it('merges runs and drops non-package probes for store candidates', () => {
		const merged = mergeRequestLogs([
			'26/listings.sty\n26/main.aux',
			'33/cmr10.vf\n26/lstmisc.sty'
		]);
		expect(merged).toHaveLength(4);
		expect(storeCandidates(merged)).toEqual([
			{ format: '26', name: 'listings.sty' },
			{ format: '26', name: 'lstmisc.sty' }
		]);
	});

	it('reads texlive-basic package headers for the core manifest', () => {
		const js = [
			'// \\ProvidesPackage{fontinst}',
			'// \\ProvidesPackage{fontinst}',
			'//   {\\@expl@provides@file@@Nnnnnn\\ProvidesPackage{Package}}',
			'// \\ProvidesPackage{ifthen}',
			'var x = 1;'
		].join('\n');
		expect(parseCorePackages(js)).toEqual(['Package', 'fontinst', 'ifthen']);
	});
});

describe('fetcher (closure from a texmf tree)', () => {
	// Fixture texmf-dist: booktabs.sty under tex//, a same-named decoy, and a
	// tfm under fonts//.
	const root = mkdtempSync(join(tmpdir(), 'papr-texmf-'));
	mkdirSync(join(root, 'texmf-dist/tex/latex/booktabs'), { recursive: true });
	mkdirSync(join(root, 'texmf-dist/doc/latex/booktabs'), { recursive: true });
	mkdirSync(join(root, 'texmf-dist/fonts/tfm/public/cm'), { recursive: true });
	writeFileSync(join(root, 'texmf-dist/tex/latex/booktabs/booktabs.sty'), '% real sty\n');
	writeFileSync(join(root, 'texmf-dist/doc/latex/booktabs/booktabs.sty'), '% doc copy\n');
	writeFileSync(join(root, 'texmf-dist/fonts/tfm/public/cm/cmr10.tfm'), 'TFM');
	afterAll(() => rmSync(root, { recursive: true, force: true }));

	it('prefers the format-appropriate subtree over a basename decoy', () => {
		const index = indexTexmfTree(root);
		const path = resolveRequest(index, { format: '26', name: 'booktabs.sty' });
		expect(path).toContain('/tex/latex/booktabs/');
	});

	it('fetches the closure and reports what the tree cannot provide', () => {
		const index = indexTexmfTree(root);
		const { resolved, missing } = fetchClosure(index, [
			{ format: '26', name: 'booktabs.sty' },
			{ format: '3', name: 'cmr10.tfm' },
			{ format: '26', name: 'nowhere.sty' }
		]);
		expect(new TextDecoder().decode(resolved.get('26/booktabs.sty'))).toBe('% real sty\n');
		expect(resolved.has('3/cmr10.tfm')).toBe(true);
		expect(missing).toEqual([{ format: '26', name: 'nowhere.sty' }]);
	});
});

describe('store-layout (emission planning)', () => {
	const entries = new Map<string, Uint8Array>([
		['26/paprnote.sty', new TextEncoder().encode('\\ProvidesPackage{paprnote}\n')],
		['3/cmr10.tfm', new Uint8Array([1, 2, 3, 4])]
	]);

	it('plans {kpseFormat}/{filename} + gz/br siblings + manifest', () => {
		const plan = planStore(entries, '2026.0');
		const paths = plan.map((f) => f.path);
		expect(paths).toEqual([
			'26/paprnote.sty',
			'26/paprnote.sty.gz',
			'26/paprnote.sty.br',
			'3/cmr10.tfm',
			'3/cmr10.tfm.gz',
			'3/cmr10.tfm.br',
			'manifest.json'
		]);
		// The compressed siblings round-trip to the original bytes.
		const raw = plan.find((f) => f.path === '26/paprnote.sty')!.bytes;
		const gz = plan.find((f) => f.path === '26/paprnote.sty.gz')!.bytes;
		const br = plan.find((f) => f.path === '26/paprnote.sty.br')!.bytes;
		expect(new Uint8Array(gunzipSync(Buffer.from(gz)))).toEqual(raw);
		expect(new Uint8Array(brotliDecompressSync(Buffer.from(br)))).toEqual(raw);
	});

	it('manifest is tlVersion-pinned, sorted, sized, and hashed', () => {
		const manifest = manifestFor('papr-tex-store', entries, '2026.0');
		expect(manifest.tlVersion).toBe('2026.0');
		expect(manifest.fileCount).toBe(2);
		expect(manifest.totalSize).toBe(27 + 4);
		expect(manifest.files.map((f) => f.path)).toEqual(['26/paprnote.sty', '3/cmr10.tfm']);
		for (const file of manifest.files) expect(file.sha256).toMatch(/^[0-9a-f]{64}$/);
	});

	it('is deterministic — same input, byte-identical plan', () => {
		const a = planStore(entries, '2026.0');
		const b = planStore(new Map([...entries.entries()].reverse()), '2026.0');
		expect(a.map((f) => f.path)).toEqual(b.map((f) => f.path));
		expect(Buffer.from(a.at(-1)!.bytes).toString()).toBe(Buffer.from(b.at(-1)!.bytes).toString());
	});

	it('rejects paths that break the store layout', () => {
		expect(() => planStore(new Map([['nested/26/x.sty', new Uint8Array(1)]]), '2026.0')).toThrow(
			/not \{kpseFormat\}\/\{filename\}/
		);
	});

	it('core pack: bare filenames + package list in its manifest', () => {
		const core = new Map([['busytex.wasm', new Uint8Array([0, 97, 115, 109])]]);
		const plan = planCorePack(core, '2026.0', ['ifthen', 'lmodern']);
		expect(plan.map((f) => f.path)).toEqual([
			'busytex.wasm',
			'busytex.wasm.gz',
			'busytex.wasm.br',
			'manifest.json'
		]);
		const manifest = JSON.parse(new TextDecoder().decode(plan.at(-1)!.bytes)) as {
			kind: string;
			corePackages: string[];
		};
		expect(manifest.kind).toBe('papr-tex-core');
		expect(manifest.corePackages).toEqual(['ifthen', 'lmodern']);
		expect(() => planCorePack(new Map([['a/b.wasm', new Uint8Array(1)]]), '2026.0', [])).toThrow(
			/bare filename/
		);
	});
});

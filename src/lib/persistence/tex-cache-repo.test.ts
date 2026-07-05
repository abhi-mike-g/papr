import { beforeEach, describe, expect, it, vi } from 'vitest';

// OPFS is browser-only; stand in with an in-memory store so the repo's
// record/blob contract can be verified under vitest.
const memory = new Map<string, Blob>();
vi.mock('./opfs', () => ({
	writeBlob: vi.fn(async (path: string, blob: Blob) => {
		memory.set(path, blob);
	}),
	readBlob: vi.fn(async (path: string) => memory.get(path) ?? null),
	deleteBlob: vi.fn(async (path: string) => {
		memory.delete(path);
	}),
	blobExists: vi.fn(async (path: string) => memory.has(path)),
	deleteTree: vi.fn(async () => {})
}));

import { db } from './db';
import {
	cacheTotalSize,
	deletePackageFile,
	getPackageFile,
	hasPackageFile,
	listPackageFiles,
	putPackageFile
} from './tex-cache-repo';

const TL = '2026';

beforeEach(async () => {
	await Promise.all(db.tables.map((t) => t.clear()));
	memory.clear();
});

describe('tex-cache-repo (DR-011)', () => {
	it('put → get round-trips a package file, blob under texlive/<tlVersion>/<path>', async () => {
		const blob = new Blob(['\\ProvidesPackage{tikz}']);
		const record = await putPackageFile('tex/tikz.sty', TL, blob);
		expect(record.origin).toBe('fetch');
		expect(record.size).toBe(blob.size);
		expect(memory.has(`texlive/${TL}/tex/tikz.sty`)).toBe(true);

		const loaded = await getPackageFile('tex/tikz.sty', TL);
		expect(loaded).not.toBeNull();
		expect(await loaded!.text()).toBe('\\ProvidesPackage{tikz}');
	});

	it('is keyed by path + tlVersion (app-global, version-scoped)', async () => {
		await putPackageFile('a.sty', '2026', new Blob(['v26']));
		await putPackageFile('a.sty', '2027', new Blob(['v27']));
		expect(await hasPackageFile('a.sty', '2026')).toBe(true);
		expect(await hasPackageFile('a.sty', '2027')).toBe(true);
		expect(await (await getPackageFile('a.sty', '2026'))!.text()).toBe('v26');
		expect(await listPackageFiles('2026')).toHaveLength(1);
	});

	it('misses return null/false without throwing', async () => {
		expect(await getPackageFile('nope.sty', TL)).toBeNull();
		expect(await hasPackageFile('nope.sty', TL)).toBe(false);
	});

	it('delete removes record and blob; total size tracks contents', async () => {
		await putPackageFile('a.sty', TL, new Blob(['aaaa']));
		await putPackageFile('b.sty', TL, new Blob(['bb']));
		expect(await cacheTotalSize(TL)).toBe(6);
		await deletePackageFile('a.sty', TL);
		expect(await hasPackageFile('a.sty', TL)).toBe(false);
		expect(memory.has(`texlive/${TL}/a.sty`)).toBe(false);
		expect(await cacheTotalSize(TL)).toBe(2);
	});
});

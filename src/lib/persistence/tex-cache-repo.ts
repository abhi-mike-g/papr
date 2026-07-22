// App-global LaTeX package cache (DR-011). Records in Dexie's texCache table;
// blobs in OPFS under texlive/<tlVersion>/<path>. This tier holds FETCHED
// long-tail files only — the engine's bundled core lives in its own
// EM_PRELOAD_CACHE. Only the /papr-tex/ resolver should write here.
import { db } from './db';
import { deleteBlob, readBlob, writeBlob } from './opfs';
import type { TexCacheRecord } from '$lib/shared/types';

function opfsPath(tlVersion: string, path: string): string {
	return `texlive/${tlVersion}/${path}`;
}

export async function putPackageFile(
	path: string,
	tlVersion: string,
	blob: Blob,
	origin: TexCacheRecord['origin'] = 'fetch'
): Promise<TexCacheRecord> {
	await writeBlob(opfsPath(tlVersion, path), blob);
	const record: TexCacheRecord = {
		path,
		tlVersion,
		size: blob.size,
		fetchedAt: Date.now(),
		origin
	};
	await db.texCache.put(record);
	return record;
}

export async function getPackageFile(path: string, tlVersion: string): Promise<Blob | null> {
	const record = await db.texCache.get([path, tlVersion]);
	if (!record) return null;
	return readBlob(opfsPath(tlVersion, path));
}

export async function hasPackageFile(path: string, tlVersion: string): Promise<boolean> {
	return (await db.texCache.get([path, tlVersion])) !== undefined;
}

export function listPackageFiles(tlVersion: string): Promise<TexCacheRecord[]> {
	return db.texCache.where('tlVersion').equals(tlVersion).toArray();
}

export async function deletePackageFile(path: string, tlVersion: string): Promise<void> {
	await db.texCache.delete([path, tlVersion]);
	await deleteBlob(opfsPath(tlVersion, path));
}

/** Total bytes cached (optionally for one TeX Live version). */
export async function cacheTotalSize(tlVersion?: string): Promise<number> {
	const records = tlVersion
		? await db.texCache.where('tlVersion').equals(tlVersion).toArray()
		: await db.texCache.toArray();
	return records.reduce((sum, r) => sum + r.size, 0);
}

/**
 * Clear fetched packages (records + OPFS blobs); returns bytes freed. Safe to
 * call anytime — a later compile re-fetches on demand (DR-011). The engine's
 * bundled-core EM_PRELOAD_CACHE is separate and untouched.
 */
export async function clearPackageCache(tlVersion?: string): Promise<number> {
	const records = tlVersion
		? await db.texCache.where('tlVersion').equals(tlVersion).toArray()
		: await db.texCache.toArray();
	const freed = records.reduce((sum, r) => sum + r.size, 0);
	for (const record of records) await deleteBlob(opfsPath(record.tlVersion, record.path));
	if (tlVersion) await db.texCache.where('tlVersion').equals(tlVersion).delete();
	else await db.texCache.clear();
	return freed;
}

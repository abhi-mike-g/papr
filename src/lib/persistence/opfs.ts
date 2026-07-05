// OPFS large-blob storage (DR-003 layer 2). PDFs, images, scenes, thumbnails
// and TeX packages live here; Dexie records hold only the key. Keys are
// '/'-separated paths, e.g. 'assets/<projectId>/<assetId>'.

async function getDir(segments: string[], create: boolean): Promise<FileSystemDirectoryHandle> {
	let dir = await navigator.storage.getDirectory();
	for (const segment of segments) {
		dir = await dir.getDirectoryHandle(segment, { create });
	}
	return dir;
}

function splitPath(path: string): { dirs: string[]; file: string } {
	const segments = path.split('/').filter((s) => s.length > 0);
	const file = segments.pop();
	if (!file) throw new Error(`opfs: invalid path '${path}'`);
	return { dirs: segments, file };
}

export async function writeBlob(path: string, blob: Blob): Promise<void> {
	const { dirs, file } = splitPath(path);
	const dir = await getDir(dirs, true);
	const handle = await dir.getFileHandle(file, { create: true });
	const writable = await handle.createWritable();
	try {
		await writable.write(blob);
	} finally {
		await writable.close();
	}
}

export async function readBlob(path: string): Promise<Blob | null> {
	try {
		const { dirs, file } = splitPath(path);
		const dir = await getDir(dirs, false);
		const handle = await dir.getFileHandle(file);
		return await handle.getFile();
	} catch (err) {
		if (err instanceof DOMException && err.name === 'NotFoundError') return null;
		throw err;
	}
}

export async function blobExists(path: string): Promise<boolean> {
	return (await readBlob(path)) !== null;
}

export async function deleteBlob(path: string): Promise<void> {
	try {
		const { dirs, file } = splitPath(path);
		const dir = await getDir(dirs, false);
		await dir.removeEntry(file);
	} catch (err) {
		if (err instanceof DOMException && err.name === 'NotFoundError') return;
		throw err;
	}
}

/** Recursively delete a directory subtree (e.g. one project's assets). */
export async function deleteTree(path: string): Promise<void> {
	const segments = path.split('/').filter((s) => s.length > 0);
	const name = segments.pop();
	if (!name) throw new Error(`opfs: invalid path '${path}'`);
	try {
		const dir = await getDir(segments, false);
		await dir.removeEntry(name, { recursive: true });
	} catch (err) {
		if (err instanceof DOMException && err.name === 'NotFoundError') return;
		throw err;
	}
}

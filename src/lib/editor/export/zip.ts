// Shared ZIP packager for every zipped export (FR-101 backup, FR-102 ODT/EPUB).
// jszip is imported lazily, inside the export worker only (NFR-01). View-free.
//
// The one rule that matters here: ODT and EPUB require `mimetype` to be the
// FIRST entry and STORED (uncompressed) — a deflated mimetype makes the file
// invalid. JSZip writes entries in insertion order and honours a per-entry
// `compression`, so callers put the mimetype entry first with `store: true`.

export interface ZipEntry {
	path: string;
	data: string | ArrayBuffer | Uint8Array;
	/** Write uncompressed (the mimetype rule above). Default: deflate. */
	store?: boolean;
}

export async function writeZip(entries: ZipEntry[]): Promise<ArrayBuffer> {
	const { default: JSZip } = await import('jszip');
	const zip = new JSZip();
	for (const entry of entries) {
		zip.file(entry.path, entry.data, entry.store ? { compression: 'STORE' } : undefined);
	}
	return zip.generateAsync({
		type: 'arraybuffer',
		compression: 'DEFLATE',
		compressionOptions: { level: 6 }
	});
}

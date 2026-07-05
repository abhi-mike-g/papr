// Real files on disk via the File System Access API, with an <a download> /
// <input type=file> fallback for browsers without it (DR-003 layer 3; FR-112).

interface FilePickerAccept {
	description: string;
	accept: Record<string, string[]>;
}
interface SaveFilePicker {
	(options: { suggestedName?: string; types?: FilePickerAccept[] }): Promise<FileSystemFileHandle>;
}
interface OpenFilePicker {
	(options: { types?: FilePickerAccept[]; multiple?: boolean }): Promise<FileSystemFileHandle[]>;
}

function pickers(): { save?: SaveFilePicker; open?: OpenFilePicker } {
	if (typeof window === 'undefined') return {};
	const w = window as unknown as {
		showSaveFilePicker?: SaveFilePicker;
		showOpenFilePicker?: OpenFilePicker;
	};
	return { save: w.showSaveFilePicker, open: w.showOpenFilePicker };
}

/**
 * Write a blob to a user-chosen location. Returns how it was delivered, or
 * null if the user cancelled the picker.
 */
export async function saveFileToDisk(
	blob: Blob,
	suggestedName: string,
	types?: FilePickerAccept[]
): Promise<'fsa' | 'download' | null> {
	const { save } = pickers();
	if (save) {
		try {
			const handle = await save({ suggestedName, types });
			const writable = await handle.createWritable();
			try {
				await writable.write(blob);
			} finally {
				await writable.close();
			}
			return 'fsa';
		} catch (err) {
			if (err instanceof DOMException && err.name === 'AbortError') return null;
			throw err;
		}
	}
	const url = URL.createObjectURL(blob);
	try {
		const a = document.createElement('a');
		a.href = url;
		a.download = suggestedName;
		a.click();
	} finally {
		URL.revokeObjectURL(url);
	}
	return 'download';
}

/** Let the user pick a file to open. Returns null if cancelled/unsupported flow fails. */
export async function openFileFromDisk(accept?: FilePickerAccept[]): Promise<File | null> {
	const { open } = pickers();
	if (open) {
		try {
			const [handle] = await open({ types: accept, multiple: false });
			return handle ? await handle.getFile() : null;
		} catch (err) {
			if (err instanceof DOMException && err.name === 'AbortError') return null;
			throw err;
		}
	}
	return new Promise((resolve) => {
		const input = document.createElement('input');
		input.type = 'file';
		if (accept?.length) {
			input.accept = accept
				.flatMap((t) => Object.values(t.accept))
				.flat()
				.join(',');
		}
		input.onchange = () => resolve(input.files?.[0] ?? null);
		input.oncancel = () => resolve(null);
		input.click();
	});
}

// Test helpers for the container formats (FR-102, §12): validate STRUCTURE.
// Rendering is a reader's job; what we own is that the package is well-formed
// and that its parts parse as XML.
import JSZip from 'jszip';
import { expect } from 'vitest';

/** Every entry of a generated package, decoded as text. */
export async function readZip(buffer: ArrayBuffer): Promise<Map<string, string>> {
	const zip = await JSZip.loadAsync(buffer);
	const files = new Map<string, string>();
	for (const [path, entry] of Object.entries(zip.files)) {
		if (!entry.dir) files.set(path, await entry.async('string'));
	}
	return files;
}

/**
 * The ODT/EPUB rule, checked against the raw bytes rather than a library's
 * view: `mimetype` must be the FIRST local file header, STORED (method 0), with
 * no extra field — so its content sits at a fixed offset for sniffing.
 */
export function expectMimetypeFirst(buffer: ArrayBuffer, mimetype: string): void {
	const bytes = new Uint8Array(buffer);
	const view = new DataView(buffer);
	const ascii = (start: number, length: number) =>
		String.fromCharCode(...bytes.subarray(start, start + length));

	expect(view.getUint32(0, true)).toBe(0x04034b50); // 'PK' + 0x03 0x04
	expect(view.getUint16(8, true)).toBe(0); // compression method: STORE
	expect(view.getUint16(26, true)).toBe('mimetype'.length);
	expect(view.getUint16(28, true)).toBe(0); // no extra field
	expect(ascii(30, 'mimetype'.length)).toBe('mimetype');
	expect(ascii(38, mimetype.length)).toBe(mimetype);
}

/** Parse as XML and fail loudly on the parser's error document. */
export function parseXml(source: string, label: string): Document {
	const doc = new DOMParser().parseFromString(source, 'application/xml');
	const error = doc.querySelector('parsererror');
	expect(error?.textContent ?? `${label} is well-formed`).toBe(`${label} is well-formed`);
	return doc;
}

/** Every `.xml`/`.opf`/`.xhtml` part in a package parses as XML. */
export function expectXmlPartsWellFormed(files: Map<string, string>): string[] {
	const checked: string[] = [];
	for (const [path, source] of files) {
		if (!/\.(xml|opf|xhtml|svg)$/.test(path)) continue;
		parseXml(source, path);
		checked.push(path);
	}
	return checked;
}

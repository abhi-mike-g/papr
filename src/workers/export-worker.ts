/// <reference lib="webworker" />
// Export worker (§7, NFR-02): DOM-less serialization off the main thread —
// Markdown/HTML/TXT via TipTap's native renderers, DOCX via the docx library,
// ZIP assembly via jszip (both lazy inside the worker). The main thread
// gathers all data through the repositories; this worker only transforms.
import { renderHtmlDoc, renderMarkdownDoc, renderTextDoc } from '$lib/editor/export/render';
import { renderDocxDoc } from '$lib/editor/export/docx-render';
import { renderRtfDoc } from '$lib/editor/export/rtf-render';
import { buildOdtEntries, type OdtOptions } from '$lib/editor/export/odt-package';
import { buildEpubEntries, type EpubMeta } from '$lib/editor/export/epub-package';
import { writeZip, type ZipEntry } from '$lib/editor/export/zip';
import type { EpubChapterInput } from '$lib/editor/export/epub-render';
import type { PmDocJson } from '$lib/shared/types';

export type ExportTask =
	| { kind: 'markdown' | 'txt' | 'docx' | 'rtf'; title: string; content: PmDocJson }
	| { kind: 'html'; title: string; content: PmDocJson; diagrams: Record<string, string> }
	| { kind: 'odt'; content: PmDocJson; options: OdtOptions }
	| { kind: 'epub'; meta: EpubMeta; chapters: EpubChapterInput[] }
	| { kind: 'zip'; entries: ZipEntry[] };

export type ExportResult = { ok: true; buffer: ArrayBuffer } | { ok: false; error: string };

const encoder = new TextEncoder();

function textBuffer(text: string): ArrayBuffer {
	return encoder.encode(text).buffer as ArrayBuffer;
}

async function run(task: ExportTask): Promise<ArrayBuffer> {
	switch (task.kind) {
		case 'markdown':
			return textBuffer(renderMarkdownDoc(task.content));
		case 'txt':
			return textBuffer(renderTextDoc(task.content));
		case 'html':
			return textBuffer(
				renderHtmlDoc(task.content, { title: task.title, diagrams: task.diagrams })
			);
		case 'docx':
			return renderDocxDoc(task.content, task.title);
		case 'rtf':
			return textBuffer(renderRtfDoc(task.content, task.title));
		case 'odt':
			return writeZip(buildOdtEntries(task.content, task.options));
		case 'epub':
			return writeZip(buildEpubEntries(task.meta, task.chapters));
		case 'zip':
			return writeZip(task.entries);
	}
}

self.onmessage = (event: MessageEvent<{ id: number; task: ExportTask }>) => {
	const { id, task } = event.data;
	void run(task)
		.then((buffer) => {
			(self as unknown as DedicatedWorkerGlobalScope).postMessage({ id, ok: true, buffer }, [
				buffer
			]);
		})
		.catch((error: unknown) => {
			(self as unknown as DedicatedWorkerGlobalScope).postMessage({
				id,
				ok: false,
				error: error instanceof Error ? error.message : String(error)
			});
		});
};

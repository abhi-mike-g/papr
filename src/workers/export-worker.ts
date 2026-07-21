/// <reference lib="webworker" />
// Export worker (§7, NFR-02): DOM-less serialization off the main thread —
// Markdown/HTML/TXT via TipTap's native renderers, DOCX via the docx library,
// ZIP assembly via jszip (both lazy inside the worker). The main thread
// gathers all data through the repositories; this worker only transforms.
import { renderHtmlDoc, renderMarkdownDoc, renderTextDoc } from '$lib/editor/export/render';
import { renderDocxDoc } from '$lib/editor/export/docx-render';
import type { PmDocJson } from '$lib/shared/types';

export type ExportTask =
	| { kind: 'markdown' | 'txt' | 'docx'; title: string; content: PmDocJson }
	| { kind: 'html'; title: string; content: PmDocJson; diagrams: Record<string, string> }
	| { kind: 'zip'; entries: { path: string; data: string | ArrayBuffer }[] };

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
		case 'zip': {
			const { default: JSZip } = await import('jszip');
			const zip = new JSZip();
			for (const entry of task.entries) zip.file(entry.path, entry.data);
			return zip.generateAsync({
				type: 'arraybuffer',
				compression: 'DEFLATE',
				compressionOptions: { level: 6 }
			});
		}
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

// Export menu → pipeline glue. Everything heavy stays behind dynamic imports
// (NFR-01): the persistence/export orchestrator (worker, jszip) loads on the
// first export, the paged print pipeline runs in its own route/tab (DR-007).
import { base } from '$app/paths';
import type { DocumentRecord, ProjectRecord } from '$lib/shared/types';

export type DocExportFormat =
	'markdown' | 'html' | 'pdf' | 'docx' | 'odt' | 'rtf' | 'epub' | 'json' | 'txt' | 'zip';

/** CMP-20, note + book. Diagram and typeset modes keep their own lists. */
export const DOC_EXPORT_ITEMS: { id: DocExportFormat; label: string }[] = [
	{ id: 'markdown', label: 'Markdown (.md)' },
	{ id: 'html', label: 'HTML (.html)' },
	{ id: 'pdf', label: 'PDF (print…)' },
	{ id: 'docx', label: 'Word (.docx)' },
	{ id: 'odt', label: 'OpenDocument (.odt)' },
	{ id: 'rtf', label: 'Rich Text (.rtf)' },
	{ id: 'epub', label: 'EPUB (.epub)' },
	{ id: 'json', label: 'JSON (.json)' },
	{ id: 'txt', label: 'Plain text (.txt)' },
	{ id: 'zip', label: 'Project backup (.zip)' }
];

/**
 * CMP-20, diagram mode. The scene is not a ProseMirror document, so the
 * document formats (incl. ODT/RTF/EPUB) do not apply — only the scene itself
 * and the project backup.
 */
export const DIAGRAM_EXPORT_ITEMS: { id: string; label: string }[] = [
	{ id: 'svg', label: 'Scene as SVG (.svg)' },
	{ id: 'png', label: 'Scene as PNG (.png)' },
	{ id: 'zip', label: 'Project backup (.zip)' }
];

/**
 * CMP-20, typeset mode. PDF stays the toolbar's one-click primary (native
 * engine output, FR-053); the menu carries the backup. Typeset sources are
 * UTF-8 `.typ`/`.tex`, not a ProseMirror tree — no document formats.
 */
export const TYPESET_EXPORT_ITEMS: { id: string; label: string }[] = [
	{ id: 'zip', label: 'Project backup (.zip)' }
];

/** Formats that act on the whole project rather than the active document. */
export const PROJECT_WIDE_EXPORTS: readonly DocExportFormat[] = ['zip', 'epub'];

/** Open the paged.js print view for a document (rich-text PDF, DR-007). */
export function openPrintView(projectId: string, docId: string): void {
	window.open(`${base}/project/${projectId}/print?doc=${docId}`, '_blank', 'noopener');
}

/** Run one export-menu action for the active rich-text document. */
export async function runDocExport(
	project: ProjectRecord,
	doc: DocumentRecord,
	format: DocExportFormat
): Promise<void> {
	if (format === 'pdf') {
		openPrintView(project.id, doc.id);
		return;
	}
	const exporter = await import('$lib/persistence/export');
	if (format === 'zip') {
		await exporter.exportProjectZip(project);
		return;
	}
	// EPUB is the book itself, not the open chapter (FR-102).
	if (format === 'epub') {
		await exporter.exportEpub(project);
		return;
	}
	await exporter.exportDocument(project, doc, format);
}

/** ZIP backup for projects without a rich-text document surface. */
export async function runProjectBackup(project: ProjectRecord): Promise<void> {
	const exporter = await import('$lib/persistence/export');
	await exporter.exportProjectZip(project);
}

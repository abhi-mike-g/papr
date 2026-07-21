// Export menu → pipeline glue. Everything heavy stays behind dynamic imports
// (NFR-01): the persistence/export orchestrator (worker, jszip) loads on the
// first export, the paged print pipeline runs in its own route/tab (DR-007).
import { base } from '$app/paths';
import type { DocumentRecord, ProjectRecord } from '$lib/shared/types';

export type DocExportFormat = 'markdown' | 'html' | 'pdf' | 'docx' | 'json' | 'txt' | 'zip';

export const DOC_EXPORT_ITEMS: { id: DocExportFormat; label: string }[] = [
	{ id: 'markdown', label: 'Markdown (.md)' },
	{ id: 'html', label: 'HTML (.html)' },
	{ id: 'pdf', label: 'PDF (print…)' },
	{ id: 'docx', label: 'Word (.docx)' },
	{ id: 'json', label: 'JSON (.json)' },
	{ id: 'txt', label: 'Plain text (.txt)' },
	{ id: 'zip', label: 'Project backup (.zip)' }
];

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
	await exporter.exportDocument(project, doc, format);
}

/** ZIP backup for projects without a rich-text document surface. */
export async function runProjectBackup(project: ProjectRecord): Promise<void> {
	const exporter = await import('$lib/persistence/export');
	await exporter.exportProjectZip(project);
}

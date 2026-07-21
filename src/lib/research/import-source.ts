// Research source import + lifecycle (FR-090/092). A source is a binder
// document of type 'research' inside the book's "Research" folder, paired
// with an `assets` record whose binary lives in OPFS; `asset.meta.documentId`
// links the two. All storage through the repositories.
import { addAsset, deleteAsset, listAssetsByProject } from '$lib/persistence/asset-repo';
import { createDocument, listDocumentsByProject } from '$lib/persistence/document-repo';
import { sanitizeHtml } from './sanitize-html';
import type {
	AssetKind,
	AssetRecord,
	DocumentId,
	DocumentRecord,
	ProjectId
} from '$lib/shared/types';

export const RESEARCH_FOLDER_TITLE = 'Research';

/** The book's root "Research" folder, created on first import (FR-090). */
export async function ensureResearchFolder(projectId: ProjectId): Promise<DocumentRecord> {
	const docs = await listDocumentsByProject(projectId);
	const existing = docs.find(
		(d) => d.type === 'folder' && d.parentId === null && d.title === RESEARCH_FOLDER_TITLE
	);
	if (existing) return existing;
	return createDocument({ projectId, title: RESEARCH_FOLDER_TITLE, type: 'folder' });
}

async function createSource(
	projectId: ProjectId,
	title: string,
	kind: AssetKind,
	blob: Blob,
	filename: string,
	meta: Record<string, unknown> = {}
): Promise<DocumentRecord> {
	const folder = await ensureResearchFolder(projectId);
	const doc = await createDocument({
		projectId,
		parentId: folder.id,
		title,
		type: 'research'
	});
	await addAsset({ projectId, kind, filename, blob, meta: { ...meta, documentId: doc.id } });
	return doc;
}

/** Import a picked PDF or image file (FR-090). */
export async function importFileSource(
	projectId: ProjectId,
	kind: 'pdf' | 'image',
	file: File
): Promise<DocumentRecord> {
	return createSource(projectId, file.name, kind, file, file.name);
}

/**
 * Import a web page from fetched-or-pasted HTML (FR-090): the reader-view
 * sanitized HTML is what gets stored — never the live page.
 */
export async function importWebSource(
	projectId: ProjectId,
	url: string,
	rawHtml: string
): Promise<DocumentRecord> {
	const reader = sanitizeHtml(rawHtml, url || 'Web source');
	const blob = new Blob([reader.html], { type: 'text/html' });
	return createSource(projectId, reader.title, 'web', blob, `${reader.title}.html`, { url });
}

/** The asset backing a research document, if any (FR-092 lookup). */
export async function assetForDocument(
	projectId: ProjectId,
	documentId: DocumentId
): Promise<AssetRecord | undefined> {
	const assets = await listAssetsByProject(projectId);
	return assets.find((asset) => asset.meta['documentId'] === documentId);
}

/**
 * Delete the assets (records + OPFS blobs) behind research documents about to
 * be deleted — the binder delete calls this first so no blob is orphaned.
 */
export async function deleteResearchAssets(
	projectId: ProjectId,
	documentIds: DocumentId[]
): Promise<void> {
	if (documentIds.length === 0) return;
	const ids = new Set<string>(documentIds);
	const assets = await listAssetsByProject(projectId);
	for (const asset of assets) {
		const linked = asset.meta['documentId'];
		if (typeof linked === 'string' && ids.has(linked)) await deleteAsset(asset.id);
	}
}

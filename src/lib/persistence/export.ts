// Export/import orchestration (FR-100/101/112): gathers everything from the
// repositories on the main thread, delegates heavy serialization to the
// export worker (§7), and lands files on disk via fsa.ts. Import restores a
// ZIP backup as a NEW project — fresh ids throughout, structure/content/blobs
// intact. This module lives in persistence/ and is always lazy-imported.
import ExportWorker from '../../workers/export-worker?worker';
import { db } from './db';
import { readBlob, writeBlob } from './opfs';
import { saveFileToDisk } from './fsa';
import { getDiagramByOwner } from './diagram-repo';
import { listAssetsByProject } from './asset-repo';
import { listDocumentsByProject } from './document-repo';
import { listSnapshots } from './snapshot-repo';
import {
	newAssetId,
	newDiagramId,
	newDocumentId,
	newProjectId,
	newSnapshotId,
	type AssetRecord,
	type DiagramRecord,
	type DocumentId,
	type DocumentRecord,
	type PmDocJson,
	type ProjectId,
	type ProjectRecord,
	type SnapshotRecord
} from '$lib/shared/types';
import type { ExportResult, ExportTask } from '../../workers/export-worker';

// ——— worker client ———

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<
	number,
	{ resolve: (r: ExportResult) => void; reject: (e: Error) => void }
>();

function runTask(task: ExportTask, transfer: Transferable[] = []): Promise<ExportResult> {
	if (!worker) {
		worker = new ExportWorker();
		worker.onmessage = (event: MessageEvent<{ id: number } & ExportResult>) => {
			const { id, ...result } = event.data;
			const entry = pending.get(id);
			pending.delete(id);
			if (!entry) return;
			if (result.ok) entry.resolve(result);
			else entry.reject(new Error(result.error));
		};
	}
	const id = nextId++;
	return new Promise((resolve, reject) => {
		pending.set(id, { resolve, reject });
		worker!.postMessage({ id, task }, transfer);
	});
}

// ——— single-document exports (FR-100/101) ———

export type DocumentExportFormat = 'markdown' | 'html' | 'txt' | 'json' | 'docx';

const FORMAT_META: Record<DocumentExportFormat, { ext: string; mime: string }> = {
	markdown: { ext: 'md', mime: 'text/markdown' },
	html: { ext: 'html', mime: 'text/html' },
	txt: { ext: 'txt', mime: 'text/plain' },
	json: { ext: 'json', mime: 'application/json' },
	docx: {
		ext: 'docx',
		mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
	}
};

function filenameFor(title: string, ext: string): string {
	const slug =
		title
			.trim()
			.replace(/[^\p{L}\p{N}]+/gu, '-')
			.replace(/^-+|-+$/g, '') || 'document';
	return `${slug}.${ext}`;
}

/** Every embedId referenced by excalidrawEmbed nodes in a PM document. */
export function collectEmbedIds(content: unknown, into: Set<string> = new Set()): Set<string> {
	if (Array.isArray(content)) {
		for (const child of content) collectEmbedIds(child, into);
		return into;
	}
	if (typeof content !== 'object' || content === null) return into;
	const node = content as { type?: string; attrs?: { embedId?: string }; content?: unknown };
	if (node.type === 'excalidrawEmbed' && typeof node.attrs?.embedId === 'string') {
		into.add(node.attrs.embedId);
	}
	collectEmbedIds(node.content, into);
	return into;
}

/** embedId → SVG thumbnail text, for self-contained HTML export. */
async function gatherDiagramSvgs(content: PmDocJson): Promise<Record<string, string>> {
	const svgs: Record<string, string> = {};
	for (const embedId of collectEmbedIds(content)) {
		const record = await getDiagramByOwner(embedId);
		const blob = record?.thumbnail ? await readBlob(record.thumbnail) : null;
		if (blob) svgs[embedId] = await blob.text();
	}
	return svgs;
}

/**
 * Export one rich-text document (FR-100/101 minus PDF, which is the paged
 * print route). Returns how the file was delivered, or null on user cancel.
 */
export async function exportDocument(
	project: ProjectRecord,
	doc: DocumentRecord,
	format: DocumentExportFormat
): Promise<'fsa' | 'download' | null> {
	const content = (typeof doc.content === 'object' ? doc.content : { type: 'doc' }) as PmDocJson;
	const { ext, mime } = FORMAT_META[format];
	const title = doc.title || project.name;

	let blob: Blob;
	if (format === 'json') {
		// The raw stored ProseMirror JSON (FR-100 AC) — no transform to drift.
		blob = new Blob([JSON.stringify(content, null, '\t')], { type: mime });
	} else {
		const task: ExportTask =
			format === 'html'
				? { kind: 'html', title, content, diagrams: await gatherDiagramSvgs(content) }
				: { kind: format, title, content };
		const result = await runTask(task);
		if (!result.ok) throw new Error(result.error);
		blob = new Blob([result.buffer], { type: mime });
	}
	return saveFileToDisk(blob, filenameFor(title, ext), [
		{ description: format.toUpperCase(), accept: { [mime]: [`.${ext}`] } }
	]);
}

// ——— ZIP project backup (FR-112) ———

export const ARCHIVE_FORMAT = 'papr-project';
export const ARCHIVE_SCHEMA_VERSION = 1;

export interface ArchiveManifest {
	format: typeof ARCHIVE_FORMAT;
	schemaVersion: number;
	exportedAt: number;
	project: ProjectRecord;
}

export interface ProjectArchive {
	manifest: ArchiveManifest;
	documents: DocumentRecord[];
	snapshots: SnapshotRecord[];
	diagrams: DiagramRecord[];
	assets: AssetRecord[];
	/** zip path → binary; paths reference the ORIGINAL record ids. */
	blobs: Map<string, ArrayBuffer>;
}

export const sceneZipPath = (id: string) => `blobs/diagrams/${id}/scene`;
export const thumbnailZipPath = (id: string) => `blobs/diagrams/${id}/thumbnail`;
export const assetZipPath = (id: string) => `blobs/assets/${id}`;

/** Everything the project owns, read through the repositories. */
export async function gatherProjectArchive(project: ProjectRecord): Promise<ProjectArchive> {
	const documents = await listDocumentsByProject(project.id);
	const snapshots = (await Promise.all(documents.map((d) => listSnapshots(d.id)))).flat();
	const assets = await listAssetsByProject(project.id);

	// Diagrams: the standalone scene (ownerRef = project id) plus every embed
	// referenced from document content.
	const owners = new Set<string>([project.id]);
	for (const doc of documents) {
		if (typeof doc.content === 'object') collectEmbedIds(doc.content, owners);
	}
	const diagrams: DiagramRecord[] = [];
	for (const owner of owners) {
		const record = await getDiagramByOwner(owner);
		if (record) diagrams.push(record);
	}

	const blobs = new Map<string, ArrayBuffer>();
	for (const diagram of diagrams) {
		const scene = await readBlob(diagram.sceneRef);
		if (scene) blobs.set(sceneZipPath(diagram.id), await scene.arrayBuffer());
		if (diagram.thumbnail) {
			const thumb = await readBlob(diagram.thumbnail);
			if (thumb) blobs.set(thumbnailZipPath(diagram.id), await thumb.arrayBuffer());
		}
	}
	for (const asset of assets) {
		const blob = await readBlob(asset.blobRef);
		if (blob) blobs.set(assetZipPath(asset.id), await blob.arrayBuffer());
	}

	return {
		manifest: {
			format: ARCHIVE_FORMAT,
			schemaVersion: ARCHIVE_SCHEMA_VERSION,
			exportedAt: Date.now(),
			project
		},
		documents,
		snapshots,
		diagrams,
		assets,
		blobs
	};
}

/** Flat zip entries for the worker (pure; unit-tested with parseArchive). */
export function buildArchiveEntries(
	archive: ProjectArchive
): { path: string; data: string | ArrayBuffer }[] {
	return [
		{ path: 'manifest.json', data: JSON.stringify(archive.manifest, null, '\t') },
		{ path: 'documents.json', data: JSON.stringify(archive.documents, null, '\t') },
		{ path: 'snapshots.json', data: JSON.stringify(archive.snapshots, null, '\t') },
		{ path: 'diagrams.json', data: JSON.stringify(archive.diagrams, null, '\t') },
		{ path: 'assets.json', data: JSON.stringify(archive.assets, null, '\t') },
		...[...archive.blobs].map(([path, data]) => ({ path, data }))
	];
}

/** Inverse of buildArchiveEntries, validating the manifest (FR-112). */
export function parseArchive(files: Map<string, string | ArrayBuffer>): ProjectArchive {
	const json = <T>(path: string): T => {
		const data = files.get(path);
		if (typeof data !== 'string') throw new Error(`backup is missing ${path}`);
		return JSON.parse(data) as T;
	};
	const manifest = json<ArchiveManifest>('manifest.json');
	if (manifest.format !== ARCHIVE_FORMAT) throw new Error('not a papr project backup');
	if (manifest.schemaVersion !== ARCHIVE_SCHEMA_VERSION) {
		throw new Error(`unsupported backup schema version ${manifest.schemaVersion}`);
	}
	const blobs = new Map<string, ArrayBuffer>();
	for (const [path, data] of files) {
		if (path.startsWith('blobs/') && typeof data !== 'string') blobs.set(path, data);
	}
	return {
		manifest,
		documents: json('documents.json'),
		snapshots: json('snapshots.json'),
		diagrams: json('diagrams.json'),
		assets: json('assets.json'),
		blobs
	};
}

interface RemappedArchive {
	project: ProjectRecord;
	documents: DocumentRecord[];
	snapshots: SnapshotRecord[];
	diagrams: DiagramRecord[];
	assets: AssetRecord[];
	/** zip blob path → new OPFS ref to write it to. */
	blobWrites: { zipPath: string; opfsRef: string }[];
}

function rewriteEmbedIds<T>(value: T, map: Map<string, string>): T {
	if (Array.isArray(value)) return value.map((v) => rewriteEmbedIds(v, map)) as T;
	if (typeof value !== 'object' || value === null) return value;
	const node = value as Record<string, unknown>;
	const out: Record<string, unknown> = {};
	for (const [key, v] of Object.entries(node)) out[key] = rewriteEmbedIds(v, map);
	if (
		node['type'] === 'excalidrawEmbed' &&
		typeof (node['attrs'] as { embedId?: unknown } | undefined)?.embedId === 'string'
	) {
		const attrs = out['attrs'] as { embedId: string };
		attrs.embedId = map.get(attrs.embedId) ?? attrs.embedId;
	}
	return out as T;
}

/**
 * Fresh ids for everything (FR-112 AC: an EQUIVALENT project, never a merge):
 * project, documents (parent links + snapshot refs follow), diagrams (embed
 * ids rewritten inside content), assets (meta.documentId follows). Pure.
 */
export function remapArchive(archive: ProjectArchive, now = Date.now()): RemappedArchive {
	const oldProject = archive.manifest.project;
	const projectId = newProjectId();

	const docIds = new Map<string, DocumentId>(
		archive.documents.map((d) => [d.id as string, newDocumentId()])
	);
	// ownerRef is either the project id (standalone) or an embed node id.
	const embedIds = new Map<string, string>();
	for (const diagram of archive.diagrams) {
		if (diagram.ownerRef !== (oldProject.id as string)) {
			embedIds.set(diagram.ownerRef, crypto.randomUUID());
		}
	}

	const project: ProjectRecord = {
		...oldProject,
		id: projectId,
		folderId: null, // dashboard folders are app-local, not part of a backup
		createdAt: now,
		updatedAt: now
	};

	const documents = archive.documents.map((doc) => ({
		...doc,
		id: docIds.get(doc.id as string)!,
		projectId,
		parentId: doc.parentId === null ? null : (docIds.get(doc.parentId as string) ?? null),
		content: typeof doc.content === 'object' ? rewriteEmbedIds(doc.content, embedIds) : doc.content
	}));

	const snapshots = archive.snapshots
		.filter((s) => docIds.has(s.documentId as string))
		.map((snapshot) => ({
			...snapshot,
			id: newSnapshotId(),
			documentId: docIds.get(snapshot.documentId as string)!,
			content:
				typeof snapshot.content === 'object'
					? rewriteEmbedIds(snapshot.content, embedIds)
					: snapshot.content
		}));

	const blobWrites: RemappedArchive['blobWrites'] = [];
	const diagrams = archive.diagrams.map((diagram) => {
		const id = newDiagramId();
		const sceneRef = `diagrams/${id}/scene`;
		const thumbnailRef = `diagrams/${id}/thumbnail`;
		if (archive.blobs.has(sceneZipPath(diagram.id))) {
			blobWrites.push({ zipPath: sceneZipPath(diagram.id), opfsRef: sceneRef });
		}
		const hasThumb = archive.blobs.has(thumbnailZipPath(diagram.id));
		if (hasThumb) blobWrites.push({ zipPath: thumbnailZipPath(diagram.id), opfsRef: thumbnailRef });
		return {
			id,
			ownerRef:
				diagram.ownerRef === (oldProject.id as string)
					? (projectId as string)
					: (embedIds.get(diagram.ownerRef) ?? diagram.ownerRef),
			sceneRef,
			thumbnail: hasThumb ? thumbnailRef : ''
		} satisfies DiagramRecord;
	});

	const assets = archive.assets.map((asset) => {
		const id = newAssetId();
		const blobRef = `assets/${projectId}/${id}`;
		if (archive.blobs.has(assetZipPath(asset.id))) {
			blobWrites.push({ zipPath: assetZipPath(asset.id), opfsRef: blobRef });
		}
		const linked = asset.meta['documentId'];
		return {
			...asset,
			id,
			projectId,
			blobRef,
			meta: {
				...asset.meta,
				...(typeof linked === 'string' && docIds.has(linked)
					? { documentId: docIds.get(linked) }
					: {})
			}
		} satisfies AssetRecord;
	});

	return { project, documents, snapshots, diagrams, assets, blobWrites };
}

/** Export the whole project as a `.zip` backup to disk (FR-112). */
export async function exportProjectZip(project: ProjectRecord): Promise<'fsa' | 'download' | null> {
	const archive = await gatherProjectArchive(project);
	const entries = buildArchiveEntries(archive);
	const result = await runTask(
		{ kind: 'zip', entries },
		entries.flatMap((e) => (typeof e.data === 'string' ? [] : [e.data]))
	);
	if (!result.ok) throw new Error(result.error);
	const blob = new Blob([result.buffer], { type: 'application/zip' });
	return saveFileToDisk(blob, filenameFor(project.name, 'papr.zip'), [
		{ description: 'papr backup', accept: { 'application/zip': ['.zip'] } }
	]);
}

/**
 * Import a `.zip` backup as a NEW project (FR-112): parse, validate, remap to
 * fresh ids, write records + OPFS blobs. Returns the new project's id.
 * (This module is inside persistence/ — direct db/opfs access is sanctioned.)
 */
export async function importProjectZip(file: Blob): Promise<ProjectId> {
	const { default: JSZip } = await import('jszip');
	const zip = await JSZip.loadAsync(file);
	const files = new Map<string, string | ArrayBuffer>();
	for (const [path, entry] of Object.entries(zip.files)) {
		if (entry.dir) continue;
		files.set(
			path,
			path.startsWith('blobs/') ? await entry.async('arraybuffer') : await entry.async('string')
		);
	}
	const archive = parseArchive(files);
	const remapped = remapArchive(archive);

	await db.transaction(
		'rw',
		[db.projects, db.documents, db.snapshots, db.diagrams, db.assets],
		async () => {
			await db.projects.add(remapped.project);
			await db.documents.bulkAdd(remapped.documents);
			await db.snapshots.bulkAdd(remapped.snapshots);
			await db.diagrams.bulkAdd(remapped.diagrams);
			await db.assets.bulkAdd(remapped.assets);
		}
	);
	// OPFS is not transactional — blobs land after the records.
	for (const write of remapped.blobWrites) {
		const data = archive.blobs.get(write.zipPath);
		if (data) await writeBlob(write.opfsRef, new Blob([data]));
	}
	return remapped.project.id;
}

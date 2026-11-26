// Shared domain types — the ARCHITECTURE.md §5 data model, with branded IDs.

export type ProjectId = string & { readonly __brand: 'ProjectId' };
export type DocumentId = string & { readonly __brand: 'DocumentId' };
export type DiagramId = string & { readonly __brand: 'DiagramId' };
export type AssetId = string & { readonly __brand: 'AssetId' };
export type SnapshotId = string & { readonly __brand: 'SnapshotId' };
export type FolderId = string & { readonly __brand: 'FolderId' };

export const newProjectId = (): ProjectId => crypto.randomUUID() as ProjectId;
export const newDocumentId = (): DocumentId => crypto.randomUUID() as DocumentId;
export const newDiagramId = (): DiagramId => crypto.randomUUID() as DiagramId;
export const newAssetId = (): AssetId => crypto.randomUUID() as AssetId;
export const newSnapshotId = (): SnapshotId => crypto.randomUUID() as SnapshotId;
export const newFolderId = (): FolderId => crypto.randomUUID() as FolderId;

export type ProjectType = 'note' | 'book' | 'typst' | 'latex' | 'diagram';
export type DocumentType = 'chapter' | 'scene' | 'note' | 'research' | 'folder' | 'typeset-file';
export type TypesetEngine = 'typst' | 'latex';
/** Cycle order todo → drafting → needs-edit → complete (FR-025). */
export type DocStatus = 'todo' | 'drafting' | 'needs-edit' | 'complete';
export type AssetKind = 'pdf' | 'image' | 'web';

/**
 * Document content is ProseMirror JSON for rich-text docs, or a UTF-8 source
 * string for typeset files (`.typ`/`.tex`). Never HTML (DR-002).
 */
export interface PmDocJson {
	type: 'doc';
	content?: unknown[];
	[key: string]: unknown;
}
export type DocumentContent = PmDocJson | string;

export interface ProjectRecord {
	id: ProjectId;
	name: string;
	type: ProjectType;
	folderId: FolderId | null;
	tags: string[];
	createdAt: number;
	updatedAt: number;
	metadata: Record<string, unknown>;
}

/**
 * Label color: a fixed palette of existing tokens (Design.md §2 "Label
 * palette") — never a new hex.
 */
export type LabelColor =
	'status-todo' | 'status-drafting' | 'status-needs-edit' | 'status-complete' | 'marker' | 'accent';

/** One entry of the project label model, `projects.metadata.labels` (§5). */
export interface ProjectLabel {
	id: string;
	name: string;
	color: LabelColor;
}

/**
 * Where a sync conflict copy came from (FR-141, INT-15): the original document,
 * the losing content's clock, the device that wrote it and when (ms). Stored as
 * `metadata.conflictOf` on a copy document, or on a note copy's project.
 */
export interface ConflictOrigin {
	documentId: DocumentId;
	clock: string;
	deviceId: string;
	at: number;
}

/** Small per-document view state (§5); optional and non-indexed. */
export interface DocumentMetadata {
	/** Corkboard freeform position (FR-072, SCR-10). */
	corkboard?: { x: number; y: number };
	/** Set on a sync conflict copy (FR-141). */
	conflictOf?: ConflictOrigin;
	[key: string]: unknown;
}

export interface DocumentRecord {
	id: DocumentId;
	projectId: ProjectId;
	/** Builds the binder tree; null = root. */
	parentId: DocumentId | null;
	/** Sorts siblings. */
	order: number;
	title: string;
	type: DocumentType;
	/** Set on `typeset-file` records; ignored otherwise. */
	engine?: TypesetEngine;
	content: DocumentContent;
	synopsis: string;
	/**
	 * Label id from the project label model (§5). Legacy free-text values are
	 * migrated to labels on first project load.
	 */
	label: string | null;
	status: DocStatus;
	metadata?: DocumentMetadata;
}

export interface DiagramRecord {
	id: DiagramId;
	/** A standalone diagram project id OR an excalidrawEmbed node id. */
	ownerRef: string;
	/** OPFS key of the serialized scene. */
	sceneRef: string;
	/** OPFS key of the SVG thumbnail ('' until first save). */
	thumbnail: string;
	/** Last scene-save time; the orphan-GC grace window reads it (FR-044 debt).
	 * Optional: records written before the GC landed lack it (treated as aged). */
	updatedAt?: number;
}

export interface AssetRecord {
	id: AssetId;
	projectId: ProjectId;
	kind: AssetKind;
	/** OPFS key of the binary. */
	blobRef: string;
	filename: string;
	meta: Record<string, unknown>;
}

export interface SnapshotRecord {
	id: SnapshotId;
	documentId: DocumentId;
	/** Full content copy (FR-080). */
	content: DocumentContent;
	createdAt: number;
	label: string | null;
}

export interface FolderRecord {
	id: FolderId;
	name: string;
	order: number;
}

/**
 * App-global LaTeX package cache record (DR-011). Keyed by [path+tlVersion];
 * blobs live in OPFS under texlive/<tlVersion>/<path>. Holds fetched long-tail
 * files only — the bundled core lives in the engine's EM_PRELOAD_CACHE.
 */
export interface TexCacheRecord {
	path: string;
	tlVersion: string;
	size: number;
	fetchedAt: number;
	origin: 'bundle' | 'fetch';
}

export interface SettingRecord {
	key: string;
	value: unknown;
}

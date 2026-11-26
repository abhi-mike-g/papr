// Conflict copies (FR-141, design §5 + §6.2, INT-15): when one document's
// content was edited on two devices, the losing version is written out as a
// visible new record beside the original, so nothing typed is silently lost.
// Only the device that applies the losing side creates it; a copy is an
// ordinary new record (fresh id, fresh clocks, dirty) that syncs like any other.
// Runs inside applyRemoteStates' transaction: IndexedDB only.
import { db } from '../db';
import { freshMeta } from './capture';
import { fromFieldValues, toFieldValues } from './fields';
import { deviceOfHlc, parseHlc } from './hlc';
import { canonical, type MergeOutcome } from './merge';
import { getMeta, getRow, placementOf, putRecord, type Row, type TxContext } from './apply-tx';
import {
	newDocumentId,
	newProjectId,
	type ConflictOrigin,
	type DocumentId
} from '$lib/shared/types';
import type { SyncedTable } from './types';

export interface ConflictCopyRef {
	table: 'documents' | 'projects';
	pk: string;
	/** The original document's id. */
	of: string;
}

export type Loser = NonNullable<MergeOutcome['loser']>;

export interface CopyResult {
	ref: ConflictCopyRef;
	/** The copy document's id (inside the new project, for a note copy). */
	documentId: string;
	/** A note copy's new project id. */
	projectId?: string;
}

const SUFFIX = ' (conflict copy)';

/** `main.typ` → `main (conflict copy).typ`; a name without an extension gets the suffix. */
export function typesetCopyTitle(title: string): string {
	const dot = title.lastIndexOf('.');
	return dot > 0 ? `${title.slice(0, dot)}${SUFFIX}${title.slice(dot)}` : `${title}${SUFFIX}`;
}

function isOrigin(metadata: unknown, origin: ConflictOrigin): boolean {
	if (typeof metadata !== 'object' || metadata === null || !('conflictOf' in metadata))
		return false;
	const c: unknown = metadata.conflictOf;
	return (
		typeof c === 'object' &&
		c !== null &&
		'documentId' in c &&
		'clock' in c &&
		c.documentId === origin.documentId &&
		c.clock === origin.clock
	);
}

/** One copy per (document, losing clock): a re-detected conflict never piles up copies. */
async function copyExists(projectId: string, origin: ConflictOrigin): Promise<boolean> {
	const docs = projectId ? await db.documents.where('projectId').equals(projectId).toArray() : [];
	if (docs.some((d) => isOrigin(d.metadata, origin))) return true;
	return (await db.projects.toArray()).some((p) => isOrigin(p.metadata, origin));
}

/** The owning project as stored, else as its delete marker last saw it; undefined when unknown. */
async function owningProject(projectId: string): Promise<Row | undefined> {
	if (!projectId) return undefined;
	const row = await getRow('projects', projectId);
	if (row) return row;
	const last = (await getMeta('projects', projectId))?.deleted?.last;
	if (!last) return undefined;
	const values: Row = {};
	for (const [unit, f] of Object.entries(last)) if (!f.absent) values[unit] = f.value;
	return fromFieldValues('projects', projectId, values);
}

/** Midway between the original and its next sibling (+0.5 when it is the last one). */
async function siblingOrder(original: Row): Promise<number> {
	const { parentId, order } = placementOf(original);
	const docs = await db.documents.where('projectId').equals(String(original.projectId)).toArray();
	let next: number | undefined;
	for (const d of docs) {
		if (d.id === original.id || (d.parentId ?? null) !== parentId || d.order <= order) continue;
		if (next === undefined || d.order < next) next = d.order;
	}
	return next === undefined ? order + 0.5 : (order + next) / 2;
}

async function writeNew(ctx: TxContext, table: SyncedTable, row: Row): Promise<void> {
	const pk = String(row.id);
	const meta = freshMeta(table, pk, toFieldValues(table, row), ctx.clock.tick());
	await putRecord(ctx, table, pk, row, meta);
}

/** The original's per-document fields a copy carries over. */
function carried(original: Row): Row {
	return {
		synopsis: original.synopsis ?? '',
		label: original.label ?? null,
		status: original.status ?? 'todo'
	};
}

async function noteCopy(
	ctx: TxContext,
	original: Row,
	project: Row,
	content: unknown,
	origin: ConflictOrigin
): Promise<CopyResult> {
	const name = `${String(project.name ?? original.title ?? '')}${SUFFIX}`;
	const metadata = typeof project.metadata === 'object' && project.metadata ? project.metadata : {};
	const now = Date.now();
	const projectRow: Row = {
		id: newProjectId(),
		name,
		type: 'note',
		folderId: project.folderId ?? null,
		tags: Array.isArray(project.tags) ? [...(project.tags as unknown[])] : [],
		createdAt: now,
		updatedAt: now,
		metadata: { ...metadata, conflictOf: origin }
	};
	const docRow: Row = {
		id: newDocumentId(),
		projectId: projectRow.id,
		parentId: null,
		order: 0,
		title: name,
		type: 'note',
		content,
		...carried(original)
	};
	await writeNew(ctx, 'projects', projectRow);
	await writeNew(ctx, 'documents', docRow);
	const projectId = String(projectRow.id);
	return {
		ref: { table: 'projects', pk: projectId, of: origin.documentId },
		documentId: String(docRow.id),
		projectId
	};
}

/**
 * Keep the losing content of a merged document (`original` = the merged row) as
 * a conflict copy placed by the owning project's type: a sibling document
 * (book, or unknown/orphan project), a sibling typeset file renamed
 * `<stem> (conflict copy)<ext>` (never the entry file), or a new note project.
 * Returns undefined when nothing would be kept (same content) or the copy exists.
 */
export async function createConflictCopy(
	ctx: TxContext,
	original: Row,
	loser: Loser
): Promise<CopyResult | undefined> {
	if (canonical(loser.value) === canonical(original.content)) return undefined;
	const documentId = String(original.id) as DocumentId;
	const origin: ConflictOrigin = {
		documentId,
		clock: loser.clock,
		deviceId: deviceOfHlc(loser.clock),
		at: parseHlc(loser.clock).ms
	};
	const projectId = typeof original.projectId === 'string' ? original.projectId : '';
	if (await copyExists(projectId, origin)) return undefined;

	const project = await owningProject(projectId);
	if (project?.type === 'note') return noteCopy(ctx, original, project, loser.value, origin);

	const title = String(original.title ?? '');
	const typeset = project?.type === 'typst' || project?.type === 'latex';
	const row: Row = {
		id: newDocumentId(),
		projectId: original.projectId,
		parentId: placementOf(original).parentId,
		order: await siblingOrder(original),
		title: typeset ? typesetCopyTitle(title) : `${title}${SUFFIX}`,
		type: original.type,
		...(original.engine !== undefined ? { engine: original.engine } : {}),
		content: loser.value,
		...carried(original),
		metadata: { conflictOf: origin }
	};
	await writeNew(ctx, 'documents', row);
	return {
		ref: { table: 'documents', pk: String(row.id), of: documentId },
		documentId: String(row.id)
	};
}

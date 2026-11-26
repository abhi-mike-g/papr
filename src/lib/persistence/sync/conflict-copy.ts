// Conflict copies (FR-141, design §5 + §6.2, INT-15): when one document's
// content was edited on two devices, the losing version is written out as a
// visible new record beside the original, so nothing typed is silently lost.
// Only a device that applies the losing side creates it; a copy is an ordinary
// new record (fresh clocks, dirty) that syncs like any other. Its id is derived
// from its origin, so devices that each apply the same losing side make the
// same record (conflictCopyId). Runs inside applyRemoteStates' transaction:
// IndexedDB only.
import { db } from '../db';
import { freshMeta } from './capture';
import { fromFieldValues, toFieldValues } from './fields';
import { deviceOfHlc, parseHlc } from './hlc';
import { canonical, type MergeOutcome } from './merge';
import { getMeta, getRow, placementOf, putRecord, type Row, type TxContext } from './apply-tx';
import type { ConflictOrigin, DocumentId, ProjectId } from '$lib/shared/types';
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

/** cyrb128 (public domain, bryc): a fast 128-bit string hash. Not cryptographic. */
function hash128(text: string): number[] {
	let h1 = 1779033703;
	let h2 = 3144134277;
	let h3 = 1013904242;
	let h4 = 2773480762;
	for (let i = 0; i < text.length; i++) {
		const k = text.charCodeAt(i);
		h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
		h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
		h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
		h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
	}
	h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
	h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
	h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
	h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
	h1 ^= h2 ^ h3 ^ h4;
	h2 ^= h1;
	h3 ^= h1;
	h4 ^= h1;
	return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

/**
 * The id of the conflict copy that keeps `documentId`'s losing content at
 * `clock`: its document, or (note copies) its project. Derived, not random —
 * the one deliberate exception to crypto.randomUUID() ids (FR-141, DR-013; see
 * CLAUDE.md Coding Style): two devices that
 * each apply the same losing side (both pulled it before either pushed its
 * copy) create the SAME record, which then merges like any other, so one
 * losing edit is one copy on every device (design §5/§6.2). UUID-shaped
 * (version 8); synchronous because it runs inside the apply transaction.
 */
export function conflictCopyId(documentId: string, clock: string, kind: 'document'): DocumentId;
export function conflictCopyId(documentId: string, clock: string, kind: 'project'): ProjectId;
export function conflictCopyId(
	documentId: string,
	clock: string,
	kind: 'document' | 'project'
): DocumentId | ProjectId {
	const hex = hash128(`papr-conflict-copy|${kind}|${documentId}|${clock}`)
		.map((w) => w.toString(16).padStart(8, '0'))
		.join('');
	const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
	const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
	return kind === 'document' ? (id as DocumentId) : (id as ProjectId);
}

const copySuffix = (n: number): string => (n === 1 ? ' (conflict copy)' : ` (conflict copy ${n})`);

/**
 * The first free name among `<name> (conflict copy)`, `<name> (conflict copy 2)`, …
 * For a typeset file the suffix goes before the extension (`main (conflict copy 2).typ`);
 * a name without an extension gets it at the end.
 */
export function conflictCopyName(name: string, taken: Set<unknown>, typeset = false): string {
	const dot = typeset ? name.lastIndexOf('.') : -1;
	const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
	for (let n = 1; ; n++) {
		const candidate = `${stem}${copySuffix(n)}${ext}`;
		if (!taken.has(candidate)) return candidate;
	}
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
function siblingOrder(original: Row, siblings: Row[]): number {
	const { order } = placementOf(original);
	let next: number | undefined;
	for (const d of siblings) {
		const o = placementOf(d).order;
		if (d.id === original.id || o <= order) continue;
		if (next === undefined || o < next) next = o;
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
	origin: ConflictOrigin,
	projectNames: Set<unknown>
): Promise<CopyResult> {
	const name = conflictCopyName(String(project.name ?? original.title ?? ''), projectNames);
	const metadata = typeof project.metadata === 'object' && project.metadata ? project.metadata : {};
	const now = Date.now();
	const projectRow: Row = {
		id: conflictCopyId(origin.documentId, origin.clock, 'project'),
		name,
		type: 'note',
		folderId: project.folderId ?? null,
		tags: Array.isArray(project.tags) ? [...(project.tags as unknown[])] : [],
		createdAt: now,
		updatedAt: now,
		metadata: { ...metadata, conflictOf: origin }
	};
	const docRow: Row = {
		id: conflictCopyId(origin.documentId, origin.clock, 'document'),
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
 * Names are unique among the siblings (all projects, for a note): `(conflict copy 2)`, …
 * Returns undefined when nothing would be kept (same content) or the copy exists
 * or existed here: one copy per (document, losing clock), on every device, so a
 * re-detected conflict never piles up.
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
	const docs = projectId
		? await db.table<Row, string>('documents').where('projectId').equals(projectId).toArray()
		: [];
	const projects = await db.table<Row, string>('projects').toArray();
	if ([...docs, ...projects].some((r) => isOrigin(r.metadata, origin))) return undefined;
	// Made here already (by another device: same id), or made and deleted here: never again.
	const copyId = conflictCopyId(documentId, loser.clock, 'document');
	if ((await getRow('documents', copyId)) || (await getMeta('documents', copyId))) return undefined;

	const project = await owningProject(projectId);
	if (project?.type === 'note') {
		const names = new Set(projects.map((p) => p.name));
		return noteCopy(ctx, original, project, loser.value, origin, names);
	}

	const { parentId } = placementOf(original);
	const siblings = docs.filter((d) => placementOf(d).parentId === parentId);
	const typeset = project?.type === 'typst' || project?.type === 'latex';
	const titles = new Set(siblings.map((d) => d.title));
	const row: Row = {
		id: copyId,
		projectId: original.projectId,
		parentId,
		order: siblingOrder(original, siblings),
		title: conflictCopyName(String(original.title ?? ''), titles, typeset),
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

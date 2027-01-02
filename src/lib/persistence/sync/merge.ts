import { HLC_ZERO, maxHlc } from './hlc';
import { mergeScenes, type SceneValue } from './scene-merge';
import type { DeleteMarker, FieldValue, Hlc, RecordState } from './types';

export interface MergeOptions {
	/** documents: this device's contentBase */
	contentBase?: Hlc;
	/** settings on join: remote wins */
	preferRemote?: boolean;
}

export interface MergeOutcome {
	state: RecordState;
	/** documents.content edited concurrently on both sides: the losing value, kept as a conflict copy. */
	loser?: { value: unknown; clock: Hlc; side: 'local' | 'remote' };
	/**
	 * units whose merged value differs from the newer input's (scene unions; always the case when it
	 * differs from BOTH inputs) — the caller must stamp a fresh clock.
	 */
	restamp: string[];
}

type Fields = Record<string, FieldValue>;
type Loser = NonNullable<MergeOutcome['loser']>;

/** Own-property lookup, so unit keys like `metadata.constructor` never hit the prototype. */
function own<T>(map: Record<string, T>, key: string): T | undefined {
	return Object.hasOwn(map, key) ? map[key] : undefined;
}

/** JSON with object keys sorted (array order kept): equality that ignores key order. */
export function canonical(v: unknown): string {
	return JSON.stringify(v, (_k, val: unknown) =>
		val !== null && typeof val === 'object' && !Array.isArray(val)
			? Object.fromEntries(Object.entries(val).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
			: val
	);
}

// Containers are always fresh; unit values are shared with the inputs and treated as immutable.
const copyField = (f: FieldValue): FieldValue => ({ ...f });
const copyFields = (fields: Fields): Fields =>
	Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, copyField(f)]));
const copyMarker = (m: DeleteMarker): DeleteMarker => ({
	at: m.at,
	seen: { ...m.seen },
	...(m.last ? { last: copyFields(m.last) } : {})
});

function copyState(s: RecordState): RecordState {
	return s.deleted
		? { table: s.table, pk: s.pk, fields: {}, deleted: copyMarker(s.deleted) }
		: { table: s.table, pk: s.pk, fields: copyFields(s.fields) };
}

/** True iff `live` holds a unit write the deleting device had not seen. */
export function survivesDelete(live: RecordState, marker: DeleteMarker): boolean {
	return Object.entries(live.fields).some(([u, f]) => f.clock > (own(marker.seen, u) ?? HLC_ZERO));
}

/**
 * One marker for two deletes: latest `at`, per-unit max `seen`, and `last` strictly
 * from the later delete (tie: remote), present or not. A fallback to the earlier
 * `last` would let two devices hold different `last`s under markers sameState
 * calls equal (it compares clocks only), so they would never converge.
 */
function mergeMarkers(local: DeleteMarker, remote: DeleteMarker): DeleteMarker {
	const keys = new Set([...Object.keys(local.seen), ...Object.keys(remote.seen)]);
	const seen = Object.fromEntries(
		[...keys].map((k) => [
			k,
			maxHlc(own(local.seen, k) ?? HLC_ZERO, own(remote.seen, k) ?? HLC_ZERO)
		])
	);
	const { last } = remote.at >= local.at ? remote : local;
	return { at: maxHlc(local.at, remote.at), seen, ...(last ? { last: copyFields(last) } : {}) };
}

/** Plain unit: present beats missing; otherwise the higher clock wins (equal = same write → remote). */
function lww(l: FieldValue | undefined, r: FieldValue | undefined): FieldValue | undefined {
	if (!l || !r) return l ?? r;
	return r.clock >= l.clock ? r : l;
}

/**
 * documents.content (L/R local/remote clocks, B the contentBase, missing = HLC_ZERO). A side equal to
 * the base is "unchanged since the last sync" and yields to a NEWER other side without a conflict.
 * Everything else is concurrent: the higher clock wins and the other value is the loser. The value
 * with the higher clock is never discarded, so a stale remote can never roll local content back.
 */
function mergeContent(
	l: FieldValue | undefined,
	r: FieldValue | undefined,
	base: Hlc
): { field?: FieldValue; loser?: Loser } {
	const L = l?.clock ?? HLC_ZERO;
	const R = r?.clock ?? HLC_ZERO;
	if (R === L) return { field: r ?? l };
	if (L === base && R > L) return { field: r };
	if (R === base && L > R) return { field: l };
	const [win, lose, side] = R > L ? [r, l, 'local' as const] : [l, r, 'remote' as const];
	const loser =
		lose && !lose.absent && lose.value !== undefined
			? { value: lose.value, clock: lose.clock, side }
			: undefined;
	return { field: win, loser };
}

function isSceneValue(v: unknown): v is SceneValue {
	if (typeof v !== 'object' || v === null || !('scene' in v)) return false;
	const scene: unknown = v.scene;
	return (
		typeof scene === 'object' &&
		scene !== null &&
		'elements' in scene &&
		Array.isArray(scene.elements)
	);
}

/**
 * diagrams.scene with different clocks: element-wise merge at the higher clock. The higher clock may
 * only carry the newer side's value, so any merge that differs from it (ignoring key order) must be
 * restamped — otherwise two devices could hold different scenes under one clock and never reconcile.
 */
function mergeSceneUnit(
	l: FieldValue,
	r: FieldValue,
	lv: SceneValue,
	rv: SceneValue
): { field: FieldValue; restamp: boolean } {
	const merged = mergeScenes(lv, l.clock, rv, r.clock);
	const newer = l.clock > r.clock ? l : r;
	if (canonical(merged) === canonical(newer.value)) return { field: newer, restamp: false };
	return { field: { value: merged, clock: maxHlc(l.clock, r.clock) }, restamp: true };
}

function mergeLive(local: RecordState, remote: RecordState, base: Hlc): MergeOutcome {
	const keys = new Set([...Object.keys(remote.fields), ...Object.keys(local.fields)]);
	const fields: [string, FieldValue][] = [];
	const restamp: string[] = [];
	let loser: Loser | undefined;
	for (const k of keys) {
		const l = own(local.fields, k);
		const r = own(remote.fields, k);
		let field: FieldValue | undefined;
		if (remote.table === 'documents' && k === 'content') {
			({ field, loser } = mergeContent(l, r, base));
		} else if (
			remote.table === 'diagrams' &&
			k === 'scene' &&
			l &&
			r &&
			l.clock !== r.clock &&
			isSceneValue(l.value) &&
			isSceneValue(r.value)
		) {
			const m = mergeSceneUnit(l, r, l.value, r.value);
			field = m.field;
			if (m.restamp) restamp.push(k);
		} else {
			field = lww(l, r);
		}
		if (field) fields.push([k, copyField(field)]);
	}
	const state: RecordState = {
		table: remote.table,
		pk: remote.pk,
		fields: Object.fromEntries(fields)
	};
	return loser ? { state, loser, restamp } : { state, restamp };
}

/**
 * Merge this device's state of a record with an incoming remote state (FR-141, design §6.2).
 * Pure: inputs are never mutated; returned containers are fresh.
 */
export function mergeStates(
	local: RecordState | null,
	remote: RecordState,
	opts: MergeOptions = {}
): MergeOutcome {
	if (local && (local.table !== remote.table || local.pk !== remote.pk)) {
		throw new Error(
			`mergeStates: ${local.table}/${local.pk} and ${remote.table}/${remote.pk} are different records`
		);
	}
	if (!local || opts.preferRemote) return { state: copyState(remote), restamp: [] };

	const { table, pk } = remote;
	if (local.deleted && remote.deleted) {
		return {
			state: { table, pk, fields: {}, deleted: mergeMarkers(local.deleted, remote.deleted) },
			restamp: []
		};
	}
	const marker = local.deleted ?? remote.deleted;
	if (marker) {
		const live = local.deleted ? remote : local;
		const state = survivesDelete(live, marker)
			? copyState(live)
			: { table, pk, fields: {}, deleted: copyMarker(marker) };
		return { state, restamp: [] };
	}
	return mergeLive(local, remote, opts.contentBase ?? HLC_ZERO);
}

/** Same record, same unit keys with equal clocks, same delete marker. Values are not compared. */
export function sameState(a: RecordState, b: RecordState): boolean {
	if (a.table !== b.table || a.pk !== b.pk) return false;
	const keys = Object.keys(a.fields);
	if (keys.length !== Object.keys(b.fields).length) return false;
	if (!keys.every((k) => own(b.fields, k)?.clock === a.fields[k].clock)) return false;
	if (!a.deleted || !b.deleted) return !a.deleted && !b.deleted;
	return (
		a.deleted.at === b.deleted.at &&
		canonical(a.deleted.seen) === canonical(b.deleted.seen) &&
		canonical(a.deleted.last ?? null) === canonical(b.deleted.last ?? null)
	);
}

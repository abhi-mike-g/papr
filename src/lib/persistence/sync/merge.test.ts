import { describe, expect, it } from 'vitest';
import { formatHlc, HLC_ZERO } from './hlc';
import { mergeStates, sameState, survivesDelete, type MergeOutcome } from './merge';
import type { SceneElement, SceneValue } from './scene-merge';
import type { DeleteMarker, FieldValue, Hlc, RecordState, SyncedTable } from './types';

const t = (n: number, device = 'a'): Hlc => formatHlc(n, 0, device);
const [t1, t2, t3, t4, t5, t6] = [1, 2, 3, 4, 5, 6].map((n) => t(n));

const fv = (value: unknown, clock: Hlc): FieldValue => ({ value, clock });
const live = (table: SyncedTable, fields: Record<string, FieldValue>, pk = 'r1'): RecordState => ({
	table,
	pk,
	fields
});
const dead = (table: SyncedTable, deleted: DeleteMarker, pk = 'r1'): RecordState => ({
	table,
	pk,
	fields: {},
	deleted
});

const el = (id: string, version: number, versionNonce = 100): SceneElement => ({
	id,
	version,
	versionNonce
});
const scene = (elements: SceneElement[], thumbnail: string | null = null): SceneValue => ({
	scene: { type: 'excalidraw', elements },
	thumbnail
});
const ids = (v: unknown) => (v as SceneValue).scene.elements.map((e) => e.id).sort();

describe('mergeStates: both live', () => {
	it('different units both survive', () => {
		const local = live('documents', { title: fv('L title', t2), status: fv('todo', t1) });
		const remote = live('documents', { title: fv('R title', t1), status: fv('complete', t3) });
		const { state } = mergeStates(local, remote);
		expect(state.fields.title).toEqual(fv('L title', t2));
		expect(state.fields.status).toEqual(fv('complete', t3));
		expect(state.deleted).toBeUndefined();
	});

	it('same unit: newer clock wins, in both argument orders', () => {
		const a = live('documents', { title: fv('old', t2) });
		const b = live('documents', { title: fv('new', t5) });
		expect(mergeStates(a, b).state.fields.title).toEqual(fv('new', t5));
		expect(mergeStates(b, a).state.fields.title).toEqual(fv('new', t5));
	});

	it('absent unit (removed metadata key) wins when newer', () => {
		const local = live('projects', { 'metadata.x': fv(1, t2) });
		const remote = live('projects', { 'metadata.x': { absent: true, clock: t5 } });
		expect(mergeStates(local, remote).state.fields['metadata.x']).toEqual({
			absent: true,
			clock: t5
		});
		expect(mergeStates(remote, local).state.fields['metadata.x']).toEqual({
			absent: true,
			clock: t5
		});
	});

	it('a unit present on one side only is kept, whatever its clock', () => {
		const local = live('projects', { name: fv('P', t3), 'metadata.a': fv(1, HLC_ZERO) });
		const remote = live('projects', { name: fv('P', t3), 'metadata.b': fv(2, t1) });
		const { state } = mergeStates(local, remote);
		expect(state.fields['metadata.a']).toEqual(fv(1, HLC_ZERO));
		expect(state.fields['metadata.b']).toEqual(fv(2, t1));
	});

	it('equal clocks are the same write: the remote value is taken', () => {
		const local = live('folders', { name: fv('L', t3) });
		const remote = live('folders', { name: fv('R', t3) });
		expect(mergeStates(local, remote).state.fields.name).toEqual(fv('R', t3));
	});

	it('local null → the remote state, no loser, no restamp', () => {
		const remote = live('documents', { title: fv('T', t2), content: fv('c', t2) });
		const out = mergeStates(null, remote);
		expect(out.state).toEqual(remote);
		expect(out.state).not.toBe(remote);
		expect(out.loser).toBeUndefined();
		expect(out.restamp).toEqual([]);
	});

	it('preferRemote returns remote even when local is newer', () => {
		const local = live('settings', { value: fv('dark', t5) }, 'theme');
		const remote = live('settings', { value: fv('light', t1) }, 'theme');
		const out = mergeStates(local, remote, { preferRemote: true });
		expect(out.state).toEqual(remote);
		expect(out.loser).toBeUndefined();
		expect(out.restamp).toEqual([]);
	});

	it('preferRemote also returns a remote marker unchanged', () => {
		const local = live('settings', { value: fv('dark', t5) }, 'theme');
		const marker: DeleteMarker = { at: t2, seen: {} };
		const remote = dead('settings', marker, 'theme');
		expect(mergeStates(local, remote, { preferRemote: true }).state).toEqual(remote);
	});

	it('refuses to merge two different records', () => {
		const a = live('documents', { title: fv('a', t1) }, 'd1');
		expect(() => mergeStates(a, live('documents', { title: fv('b', t2) }, 'd2'))).toThrow();
		expect(() => mergeStates(a, live('projects', { name: fv('b', t2) }, 'd1'))).toThrow();
	});
});

describe('mergeStates: documents.content', () => {
	const doc = (content: unknown, clock: Hlc, extra: Record<string, FieldValue> = {}) =>
		live('documents', { content: fv(content, clock), ...extra });

	it('content: local unchanged since base → remote, no loser', () => {
		const out = mergeStates(doc('L', t1), doc('R', t4), { contentBase: t1 });
		expect(out.state.fields.content).toEqual(fv('R', t4));
		expect(out.loser).toBeUndefined();
	});

	it('content: remote unchanged since base → local, no loser', () => {
		const out = mergeStates(doc('L', t4), doc('R', t1), { contentBase: t1 });
		expect(out.state.fields.content).toEqual(fv('L', t4));
		expect(out.loser).toBeUndefined();
	});

	it('content: concurrent → newer wins, older is loser', () => {
		const remoteWins = mergeStates(doc('L', t3), doc('R', t4), { contentBase: t1 });
		expect(remoteWins.state.fields.content).toEqual(fv('R', t4));
		expect(remoteWins.loser).toEqual({ value: 'L', clock: t3, side: 'local' });

		const localWins = mergeStates(doc('L', t5), doc('R', t4), { contentBase: t1 });
		expect(localWins.state.fields.content).toEqual(fv('L', t5));
		expect(localWins.loser).toEqual({ value: 'R', clock: t4, side: 'remote' });
	});

	it('content: same clock on both sides → same write, no loser', () => {
		const out = mergeStates(doc('C', t3), doc('C', t3), { contentBase: t1 });
		expect(out.state.fields.content).toEqual(fv('C', t3));
		expect(out.loser).toBeUndefined();
	});

	it('content without contentBase: an edit against a never-synced local is concurrent', () => {
		const out = mergeStates(doc('L', t2), doc('R', t3));
		expect(out.state.fields.content).toEqual(fv('R', t3));
		expect(out.loser).toEqual({ value: 'L', clock: t2, side: 'local' });
	});

	it('content missing locally counts as clock zero → remote, no loser', () => {
		const local = live('documents', { title: fv('T', t1) });
		const out = mergeStates(local, doc('R', t3));
		expect(out.state.fields.content).toEqual(fv('R', t3));
		expect(out.loser).toBeUndefined();
	});

	it('content missing remotely: local kept, no loser', () => {
		const remote = live('documents', { title: fv('T', t1) });
		const out = mergeStates(doc('L', t3), remote, { contentBase: t2 });
		expect(out.state.fields.content).toEqual(fv('L', t3));
		expect(out.loser).toBeUndefined();
	});

	// Safety refinement of "L === B → take remote": a remote OLDER than the synced local content is a
	// stale/concurrent write (e.g. pushed by a device that never pulled ours). Taking it would roll the
	// document back with no copy; the higher clock wins instead and the older value is kept as the loser.
	it('content: remote older than an unchanged local is never taken silently', () => {
		const out = mergeStates(doc('L', t5), doc('R', t3), { contentBase: t5 });
		expect(out.state.fields.content).toEqual(fv('L', t5));
		expect(out.loser).toEqual({ value: 'R', clock: t3, side: 'remote' });
	});

	it('content: local older than an unchanged remote base still loses to the higher clock', () => {
		const out = mergeStates(doc('L', t2), doc('R', t4), { contentBase: t4 });
		expect(out.state.fields.content).toEqual(fv('R', t4));
		expect(out.loser).toEqual({ value: 'L', clock: t2, side: 'local' });
	});

	it('content: an absent losing side yields no loser', () => {
		const local = live('documents', { content: { absent: true, clock: t2 } });
		const out = mergeStates(local, doc('R', t4), { contentBase: t1 });
		expect(out.state.fields.content).toEqual(fv('R', t4));
		expect(out.loser).toBeUndefined();
	});

	it('conflict detection is for documents.content only', () => {
		const local = live('snapshots', { content: fv('L', t3) });
		const remote = live('snapshots', { content: fv('R', t4) });
		const out = mergeStates(local, remote, { contentBase: t1 });
		expect(out.state.fields.content).toEqual(fv('R', t4));
		expect(out.loser).toBeUndefined();
	});
});

describe('mergeStates: diagrams.scene', () => {
	const diagram = (value: unknown, clock: Hlc) => live('diagrams', { scene: fv(value, clock) });

	it('scene union that differs from both inputs is listed in restamp', () => {
		const local = diagram(scene([el('x', 1)], 'thumbL'), t2);
		const remote = diagram(scene([el('y', 1)], 'thumbR'), t3);
		for (const out of [mergeStates(local, remote), mergeStates(remote, local)]) {
			expect(ids(out.state.fields.scene.value)).toEqual(['x', 'y']);
			expect(out.state.fields.scene.clock).toBe(t3);
			expect(out.restamp).toEqual(['scene']);
		}
	});

	it('merged scene equal to the newer input: newer unit kept, no restamp', () => {
		const older = diagram(scene([el('x', 1)]), t2);
		const newer = diagram(scene([el('x', 2), el('y', 1)], 'thumbN'), t4);
		for (const out of [mergeStates(older, newer), mergeStates(newer, older)]) {
			expect(out.state.fields.scene).toEqual(newer.fields.scene);
			expect(out.restamp).toEqual([]);
		}
	});

	// Safety refinement of "restamp only when different from BOTH": the max clock may only carry the
	// newer side's value. If the older side's elements win, the merged value must get a fresh clock,
	// or two devices can hold different scenes under one clock and never reconcile.
	it('merged scene equal to the OLDER input only is restamped', () => {
		const older = diagram(scene([el('x', 5)]), t2);
		const newer = diagram(scene([el('x', 4)]), t4);
		for (const out of [mergeStates(older, newer), mergeStates(newer, older)]) {
			const merged = out.state.fields.scene.value as SceneValue;
			expect(merged.scene.elements).toEqual([el('x', 5)]);
			expect(out.restamp).toEqual(['scene']);
		}
	});

	it('a merge differing from the newer input only in object key order is not restamped', () => {
		const older = diagram(
			{ scene: { elements: [], files: { f2: 2, f1: 1 } }, thumbnail: null },
			t2
		);
		const newer = diagram(
			{ scene: { elements: [], files: { f1: 1, f2: 2 } }, thumbnail: null },
			t4
		);
		expect(mergeStates(older, newer).restamp).toEqual([]);
		expect(mergeStates(newer, older).restamp).toEqual([]);
	});

	it('equal scene clocks are the same write: remote value, no merge, no restamp', () => {
		const local = diagram(scene([el('x', 1)]), t3);
		const remote = diagram(scene([el('y', 1)]), t3);
		const out = mergeStates(local, remote);
		expect(out.state.fields.scene).toEqual(remote.fields.scene);
		expect(out.restamp).toEqual([]);
	});

	it('a malformed scene value falls back to newer-clock-wins', () => {
		const local = diagram(scene([el('x', 1)]), t2);
		const remote = diagram('not a scene', t3);
		const out = mergeStates(local, remote);
		expect(out.state.fields.scene).toEqual(fv('not a scene', t3));
		expect(out.restamp).toEqual([]);
	});
});

describe('survivesDelete + delete markers', () => {
	it('delete wins over edits it saw', () => {
		const l = live('documents', { title: fv('T', t2) });
		const marker: DeleteMarker = { at: t3, seen: { title: t2 } };
		const r = dead('documents', marker);
		expect(survivesDelete(l, marker)).toBe(false);
		for (const out of [mergeStates(l, r), mergeStates(r, l)]) {
			expect(out.state).toEqual(dead('documents', marker));
		}
	});

	it('edit the deleter never saw survives', () => {
		const l = live('documents', { title: fv('T', t1), content: fv('C', t6) });
		const marker: DeleteMarker = { at: t3, seen: { title: t1, content: t2 } };
		expect(survivesDelete(l, marker)).toBe(true);
		for (const out of [
			mergeStates(l, dead('documents', marker)),
			mergeStates(dead('documents', marker), l)
		]) {
			expect(out.state).toEqual(l);
			expect(out.state.deleted).toBeUndefined();
		}
	});

	it('a unit the deleter never had survives', () => {
		const l = live('projects', { name: fv('P', t1), 'metadata.new': fv(true, t1) });
		const marker: DeleteMarker = { at: t5, seen: { name: t1 } };
		expect(survivesDelete(l, marker)).toBe(true);
		expect(mergeStates(dead('projects', marker), l).state).toEqual(l);
	});

	it('a removal (absent unit) the deleter never saw also survives', () => {
		const l = live('projects', { 'metadata.x': { absent: true, clock: t4 } });
		expect(survivesDelete(l, { at: t3, seen: { 'metadata.x': t2 } })).toBe(true);
	});

	it('a zero-clock (pre-sync) record does not survive a marker that never saw it', () => {
		const l = live('documents', { title: fv('T', HLC_ZERO) });
		expect(survivesDelete(l, { at: t1, seen: {} })).toBe(false);
	});

	it('two markers merge', () => {
		const m1: DeleteMarker = {
			at: t3,
			seen: { name: t2, tags: t1 },
			last: { name: fv('A', t2) }
		};
		const m2: DeleteMarker = {
			at: t(4, 'b'),
			seen: { name: t1, 'metadata.x': t2 },
			last: { name: fv('B', t1) }
		};
		const expected: DeleteMarker = {
			at: t(4, 'b'),
			seen: { name: t2, tags: t1, 'metadata.x': t2 },
			last: { name: fv('B', t1) }
		};
		for (const out of [
			mergeStates(dead('projects', m1), dead('projects', m2)),
			mergeStates(dead('projects', m2), dead('projects', m1))
		]) {
			expect(out.state).toEqual(dead('projects', expected));
			expect(out.restamp).toEqual([]);
		}
	});

	it('two markers with the same at: last from the remote', () => {
		const a: DeleteMarker = { at: t3, seen: {}, last: { name: fv('A', t1) } };
		const b: DeleteMarker = { at: t3, seen: {}, last: { name: fv('B', t1) } };
		expect(mergeStates(dead('projects', a), dead('projects', b)).state.deleted?.last).toEqual(
			b.last
		);
	});

	it('last comes strictly from the later marker, in either order (with or without last)', () => {
		const withLast: DeleteMarker = { at: t2, seen: {}, last: { name: fv('A', t1) } };
		const without: DeleteMarker = { at: t4, seen: {} };
		const laterWith: DeleteMarker = { at: t5, seen: {}, last: { name: fv('B', t1) } };
		const pairs: [DeleteMarker, DeleteMarker, DeleteMarker][] = [
			[withLast, without, without], // a later marker without last drops the earlier last
			[without, laterWith, laterWith]
		];
		for (const [x, y, later] of pairs) {
			const xy = mergeStates(dead('projects', x), dead('projects', y)).state;
			const yx = mergeStates(dead('projects', y), dead('projects', x)).state;
			expect(xy).toEqual(yx);
			// A device that only ever saw the later delete holds the very same marker, so
			// devices that sameState-agree also agree on `last`.
			expect(xy).toEqual(dead('projects', later));
		}
	});
});

describe('sameState', () => {
	it('compares clocks and unit keys, not values', () => {
		const a = live('documents', { title: fv('A', t1), content: fv('x', t2) });
		expect(sameState(a, live('documents', { content: fv('y', t2), title: fv('B', t1) }))).toBe(
			true
		);
		expect(sameState(a, live('documents', { title: fv('A', t1), content: fv('x', t3) }))).toBe(
			false
		);
		expect(sameState(a, live('documents', { title: fv('A', t1) }))).toBe(false);
		expect(
			sameState(a, live('documents', { title: fv('A', t1), content: fv('x', t2), s: fv(1, t1) }))
		).toBe(false);
		expect(sameState(a, live('documents', a.fields, 'other'))).toBe(false);
		expect(sameState(a, live('projects', a.fields))).toBe(false);
	});

	it('compares delete markers deeply, ignoring key order', () => {
		const m: DeleteMarker = { at: t3, seen: { a: t1, b: t2 }, last: { name: fv('P', t1) } };
		expect(
			sameState(
				dead('projects', m),
				dead('projects', { at: t3, seen: { b: t2, a: t1 }, last: { name: fv('P', t1) } })
			)
		).toBe(true);
		expect(sameState(dead('projects', m), dead('projects', { ...m, at: t4 }))).toBe(false);
		expect(sameState(dead('projects', m), dead('projects', { ...m, seen: { a: t1 } }))).toBe(false);
		expect(
			sameState(dead('projects', m), dead('projects', { ...m, last: { name: fv('Q', t1) } }))
		).toBe(false);
		expect(sameState(dead('projects', m), live('projects', {}))).toBe(false);
	});
});

describe('mergeStates purity', () => {
	const deepFreeze = <T>(v: T): T => {
		if (v !== null && typeof v === 'object') {
			for (const child of Object.values(v)) deepFreeze(child);
			Object.freeze(v);
		}
		return v;
	};

	it('never mutates its inputs and returns fresh containers', () => {
		const pairs: [RecordState, RecordState][] = [
			[
				live('diagrams', { scene: fv(scene([el('x', 1)]), t2), ownerRef: fv('p', t1) }),
				live('diagrams', { scene: fv(scene([el('y', 1)]), t3) })
			],
			[
				live('documents', { content: fv({ type: 'doc' }, t3) }),
				live('documents', { content: fv({ type: 'doc', x: 1 }, t4) })
			],
			[
				dead('projects', { at: t3, seen: { name: t1 }, last: { name: fv('P', t1) } }),
				dead('projects', { at: t4, seen: { tags: t2 } })
			],
			[live('projects', { name: fv('P', t5) }), dead('projects', { at: t3, seen: { name: t1 } })]
		];
		for (const [a, b] of pairs) {
			const before = JSON.stringify([a, b]);
			deepFreeze(a);
			deepFreeze(b);
			const outs: MergeOutcome[] = [
				mergeStates(a, b, { contentBase: t1 }),
				mergeStates(b, a),
				mergeStates(null, b),
				mergeStates(a, b, { preferRemote: true })
			];
			expect(JSON.stringify([a, b])).toBe(before);
			for (const out of outs) {
				expect(out.state).not.toBe(a);
				expect(out.state).not.toBe(b);
				expect(out.state.fields).not.toBe(a.fields);
				expect(out.state.fields).not.toBe(b.fields);
				for (const [k, f] of Object.entries(out.state.fields)) {
					expect(f).not.toBe(a.fields[k]);
					expect(f).not.toBe(b.fields[k]);
				}
				if (out.state.deleted) {
					expect(out.state.deleted).not.toBe(a.deleted);
					expect(out.state.deleted).not.toBe(b.deleted);
				}
			}
		}
	});
});

// ---------------------------------------------------------------------------
// Commutativity + idempotence over a fixed, deterministically generated table.
// Equal clocks always carry equal values (a clock is one write), as in the real system.

const CLOCKS: readonly Hlc[] = [t(1, 'a'), t(2, 'b'), t(3, 'a'), t(4, 'b'), t(5, 'a')];
const SCENES: readonly SceneValue[] = [
	scene([el('e1', 1)], 'th0'),
	scene([el('e1', 2), el('e2', 1)], 'th1'),
	scene([el('e1', 1), el('e3', 1)], 'th2'),
	scene([el('e2', 3)], 'th3'),
	scene([el('e1', 2), el('e2', 1)], 'th4')
];

function mulberry32(seed: number): () => number {
	let s = seed;
	return () => {
		s = (s + 0x6d2b79f5) | 0;
		let x = Math.imul(s ^ (s >>> 15), 1 | s);
		x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
		return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
	};
}

function unitAt(unit: string, i: number): FieldValue {
	if (unit === 'metadata.x' && i === 3) return { absent: true, clock: CLOCKS[i] };
	if (unit === 'scene') return fv(SCENES[i], CLOCKS[i]);
	if (unit === 'content') return fv({ type: 'doc', text: `content@${i}` }, CLOCKS[i]);
	return fv(`${unit}@${i}`, CLOCKS[i]);
}

function genLive(
	rnd: () => number,
	table: SyncedTable,
	units: readonly string[],
	always: readonly string[] = []
): RecordState {
	const fields: Record<string, FieldValue> = {};
	for (const u of units) {
		if (!always.includes(u) && rnd() < 0.3) continue;
		fields[u] = unitAt(u, Math.floor(rnd() * CLOCKS.length));
	}
	return live(table, fields);
}

function genMarker(rnd: () => number, units: readonly string[], withLast: boolean): DeleteMarker {
	const atIdx = Math.floor(rnd() * CLOCKS.length);
	const seen: Record<string, Hlc> = {};
	for (const u of units) if (rnd() < 0.6) seen[u] = CLOCKS[Math.floor(rnd() * (atIdx + 1))];
	// `last` is a function of `at`: one delete event carries one snapshot.
	return {
		at: CLOCKS[atIdx],
		seen,
		...(withLast ? { last: { name: unitAt('name', atIdx) } } : {})
	};
}

/** A marker that saw all of `l` (it wins) or all but one unit (`l` survives). */
function markerFor(rnd: () => number, l: RecordState, survives: boolean, n: number): DeleteMarker {
	const seen: [string, Hlc][] = Object.entries(l.fields).map(([u, f]) => [u, f.clock]);
	if (survives) seen.splice(Math.floor(rnd() * seen.length), 1);
	seen.push(['synopsis', CLOCKS[Math.floor(rnd() * CLOCKS.length)]]);
	return { at: t(6 + n, 'c'), seen: Object.fromEntries(seen) };
}

type Case = { name: string; a: RecordState; b: RecordState };

function buildTable(): Case[] {
	const rnd = mulberry32(20261126);
	const PROJECT_UNITS = ['name', 'tags', 'folderId', 'metadata.labels', 'metadata.x'];
	const DOC_UNITS = ['title', 'content', 'status', 'placement'];
	const cases: Case[] = [];
	for (let n = 0; n < 4; n++) {
		cases.push({
			name: `live/live projects #${n}`,
			a: genLive(rnd, 'projects', PROJECT_UNITS),
			b: genLive(rnd, 'projects', PROJECT_UNITS)
		});
		const l = genLive(rnd, 'documents', DOC_UNITS, ['title']);
		const d = dead('documents', markerFor(rnd, l, n % 2 === 1, n));
		cases.push({
			name: `live/deleted documents #${n}`,
			...(n < 2 ? { a: l, b: d } : { a: d, b: l })
		});
		cases.push({
			name: `deleted/deleted projects #${n}`,
			a: dead('projects', genMarker(rnd, PROJECT_UNITS, true)),
			b: dead('projects', genMarker(rnd, PROJECT_UNITS, true))
		});
		cases.push({
			name: `live/live diagrams #${n}`,
			a: genLive(rnd, 'diagrams', ['ownerRef', 'scene'], ['scene']),
			b: genLive(rnd, 'diagrams', ['ownerRef', 'scene'], ['scene'])
		});
		cases.push({
			name: `live/live documents content #${n}`,
			a: genLive(rnd, 'documents', DOC_UNITS),
			b: genLive(rnd, 'documents', DOC_UNITS)
		});
	}
	return cases;
}

describe('mergeStates: algebraic properties', () => {
	const table = buildTable();

	it('the generated table covers every branch', () => {
		expect(table).toHaveLength(20);
		const outs = table.map((c) => ({ c, out: mergeStates(c.a, c.b) }));
		const liveDead = outs.filter(({ c }) => c.name.startsWith('live/deleted'));
		expect(liveDead.some(({ out }) => out.state.deleted)).toBe(true);
		expect(liveDead.some(({ out }) => !out.state.deleted)).toBe(true);
		expect(outs.some(({ out }) => out.restamp.includes('scene'))).toBe(true);
		expect(outs.some(({ c, out }) => c.name.includes('diagrams') && !out.restamp.length)).toBe(
			true
		);
		expect(outs.some(({ out }) => out.loser)).toBe(true);
		expect(
			outs.some(({ c }) => c.name.startsWith('deleted/') && c.a.deleted?.at !== c.b.deleted?.at)
		).toBe(true);
	});

	it.each(table.map((c) => [c.name, c] as const))(
		'merge is commutative and idempotent on clocks: %s',
		(_name, { a, b }) => {
			const ab = mergeStates(a, b);
			const ba = mergeStates(b, a);
			// commutative: same clocks + marker (and, since equal clocks carry equal values, same state)
			expect(sameState(ab.state, ba.state)).toBe(true);
			expect(ab.state).toEqual(ba.state);
			expect(ab.restamp).toEqual(ba.restamp);
			expect(ab.loser?.clock).toEqual(ba.loser?.clock);
			expect(ab.loser?.value).toEqual(ba.loser?.value);
			// idempotent
			const m = ab.state;
			expect(sameState(mergeStates(m, m).state, m)).toBe(true);
			expect(sameState(mergeStates(a, a).state, a)).toBe(true);
			expect(sameState(mergeStates(b, b).state, b)).toBe(true);
			// absorbing: re-merging either input changes nothing
			expect(sameState(mergeStates(m, a).state, m)).toBe(true);
			expect(sameState(mergeStates(b, m).state, m)).toBe(true);
		}
	);
});

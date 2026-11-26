import { describe, expect, it } from 'vitest';
import { mergeScenes, type SceneElement, type SceneValue } from './scene-merge';
import type { Hlc } from './types';

const C1 = '000000001-0000-a' as Hlc;
const C2 = '000000002-0000-b' as Hlc;

const el = (id: string, version: number, extra: Record<string, unknown> = {}): SceneElement => ({
	id,
	version,
	versionNonce: 100,
	...extra
});
const val = (
	elements: SceneElement[],
	extra: Partial<SceneValue['scene']> = {},
	thumbnail: string | null = null
): SceneValue => ({ scene: { type: 'excalidraw', elements, ...extra }, thumbnail });
const ids = (v: SceneValue) => v.scene.elements.map((e) => e.id);
const find = (v: SceneValue, id: string) => v.scene.elements.find((e) => e.id === id);

describe('mergeScenes', () => {
	it('keeps strokes from both sides', () => {
		const m = mergeScenes(val([el('x', 1)]), C1, val([el('y', 1)]), C2);
		expect(ids(m).sort()).toEqual(['x', 'y']);
	});

	it('higher version wins per element', () => {
		const a = val([el('x', 3, { color: 'red' })]);
		const b = val([el('x', 2, { color: 'blue' })]);
		expect(find(mergeScenes(a, C1, b, C2), 'x')?.color).toBe('red');
		expect(find(mergeScenes(b, C2, a, C1), 'x')?.color).toBe('red');
	});

	it('equal version: lower versionNonce wins', () => {
		const a = val([el('x', 2, { versionNonce: 5, color: 'red' })]);
		const b = val([el('x', 2, { versionNonce: 9, color: 'blue' })]);
		expect(find(mergeScenes(a, C1, b, C2), 'x')?.color).toBe('red');
		expect(find(mergeScenes(b, C2, a, C1), 'x')?.color).toBe('red');
	});

	it('deleted elements are kept as markers', () => {
		const a = val([el('x', 4, { isDeleted: true })]);
		const b = val([el('x', 3)]);
		expect(find(mergeScenes(a, C1, b, C2), 'x')?.isDeleted).toBe(true);
		expect(find(mergeScenes(b, C2, a, C1), 'x')?.isDeleted).toBe(true);
	});

	it('files union, appState + thumbnail + top-level keys from the newer clock', () => {
		const a = val([], { files: { f1: 1 }, appState: { bg: 'a' }, source: 'A' }, 'thumbA');
		const b = val([], { files: { f2: 2 }, appState: { bg: 'b' }, source: 'B' }, 'thumbB');
		const m = mergeScenes(a, C1, b, C2);
		expect(m.scene.files).toEqual({ f1: 1, f2: 2 });
		expect(m.scene.appState).toEqual({ bg: 'b' });
		expect(m.scene.source).toBe('B');
		expect(m.thumbnail).toBe('thumbB');
		expect(mergeScenes(a, C2, b, C1).thumbnail).toBe('thumbA');
	});

	it('orders by the newer side, then the older side extras', () => {
		const a = val([el('a1', 1), el('s', 1), el('a2', 1)]);
		const b = val([el('b1', 1), el('s', 1)]);
		expect(ids(mergeScenes(a, C1, b, C2))).toEqual(['b1', 's', 'a1', 'a2']);
	});

	it('commutative, including tied clocks', () => {
		const a = val([el('x', 2, { versionNonce: 3 }), el('p', 1)], { files: { f: 1 } }, 'ta');
		const b = val([el('x', 2, { versionNonce: 7 }), el('q', 1)], { files: { g: 2 } }, 'tb');
		expect(mergeScenes(a, C1, b, C2)).toEqual(mergeScenes(b, C2, a, C1));
		expect(mergeScenes(a, C1, b, C1)).toEqual(mergeScenes(b, C1, a, C1));
	});

	it('idempotent', () => {
		const m = val([el('x', 2), el('y', 1)], { files: { f: 1 }, appState: { z: 1 } }, 't');
		expect(mergeScenes(m, C1, m, C1)).toEqual(m);
	});

	it('does not mutate inputs', () => {
		const a = val([el('x', 1)], { files: { f: 1 } }, 'ta');
		const b = val([el('y', 1)], { files: { g: 1 } }, 'tb');
		const ac = structuredClone(a);
		const bc = structuredClone(b);
		mergeScenes(a, C1, b, C2);
		expect(a).toEqual(ac);
		expect(b).toEqual(bc);
	});
});

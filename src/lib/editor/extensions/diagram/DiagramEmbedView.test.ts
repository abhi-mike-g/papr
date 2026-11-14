// @vitest-environment jsdom
// FR-044 embed view states: empty placeholder · inline SVG thumbnail ·
// selected (Remove deletes the node; the scene is left to the orphan GC so
// undo can bring the drawing back). Open flows set
// the dock's ownerRef; thumbnails refresh on the dock's saved signal. Records
// live in fake-indexeddb; OPFS is the in-memory stand-in; object URLs are
// stubbed (jsdom has none).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import type { Editor } from '@tiptap/core';
import DiagramEmbedView from './DiagramEmbedView.svelte';
import type { BlockViewProps } from '../svelte-node-view.svelte';
import { closeDiagramDock, getDiagramDock, notifyDiagramSaved } from '$lib/diagram/dock.svelte';

const memory = new Map<string, Blob>();
vi.mock('$lib/persistence/opfs', () => ({
	writeBlob: vi.fn(async (path: string, blob: Blob) => {
		memory.set(path, blob);
	}),
	readBlob: vi.fn(async (path: string) => memory.get(path) ?? null),
	deleteBlob: vi.fn(async (path: string) => {
		memory.delete(path);
	}),
	blobExists: vi.fn(async (path: string) => memory.has(path)),
	deleteTree: vi.fn(async (path: string) => {
		for (const key of [...memory.keys()]) {
			if (key.startsWith(`${path}/`)) memory.delete(key);
		}
	})
}));

import { db } from '$lib/persistence/db';
import { getDiagramByOwner, saveScene } from '$lib/persistence/diagram-repo';
import { collectDiagramOrphans, ORPHAN_GRACE_MS } from '$lib/persistence/diagram-gc';

// jsdom has no object URLs — patch the methods onto the real URL class so
// `new URL(...)` elsewhere keeps working.
let urlSeq = 0;
URL.createObjectURL = vi.fn(() => `blob:mock-${++urlSeq}`);
URL.revokeObjectURL = vi.fn();

const dock = getDiagramDock();

beforeEach(async () => {
	await Promise.all(db.tables.map((t) => t.clear()));
	memory.clear();
	closeDiagramDock();
});
afterEach(cleanup);

function makeProps(overrides: { embedId: string; editable?: boolean; selected?: boolean }) {
	const node = {
		attrs: { embedId: overrides.embedId },
		type: { name: 'excalidrawEmbed' }
	} as unknown as BlockViewProps['block']['node'];
	const editor = { view: { hasFocus: () => false } } as unknown as Editor;
	return {
		block: {
			node,
			selected: overrides.selected ?? false,
			editable: overrides.editable ?? true
		},
		editor,
		updateAttributes: vi.fn(),
		deleteNode: vi.fn(),
		selectSelf: vi.fn(),
		exitAfter: vi.fn(),
		exitBefore: vi.fn()
	} satisfies BlockViewProps;
}

async function seedDiagram(ownerRef: string, withThumbnail = true) {
	await saveScene({
		ownerRef,
		scene: new Blob(['{}'], { type: 'application/json' }),
		thumbnail: withThumbnail ? new Blob(['<svg/>'], { type: 'image/svg+xml' }) : undefined
	});
}

describe('DiagramEmbedView states (FR-044)', () => {
	it('empty: placeholder prompt when no thumbnail exists; click opens the editor', async () => {
		const props = makeProps({ embedId: 'e-empty' });
		render(DiagramEmbedView, { props });

		const empty = await screen.findByTestId('diagram-empty');
		await fireEvent.click(empty);
		expect(props.selectSelf).toHaveBeenCalled();
		expect(dock.ownerRef).toBe('e-empty');
	});

	it('read-only: the placeholder does not open the editor', async () => {
		render(DiagramEmbedView, { props: makeProps({ embedId: 'e-ro', editable: false }) });
		await fireEvent.click(await screen.findByTestId('diagram-empty'));
		expect(dock.ownerRef).toBeNull();
	});

	it('thumbnail: renders the stored SVG inline; double-click opens the editor', async () => {
		await seedDiagram('e-thumb');
		render(DiagramEmbedView, { props: makeProps({ embedId: 'e-thumb' }) });

		const thumb = await screen.findByTestId('diagram-thumbnail');
		expect(thumb.querySelector('img')?.getAttribute('src')).toMatch(/^blob:mock-/);

		await fireEvent.dblClick(thumb);
		expect(dock.ownerRef).toBe('e-thumb');
	});

	it('a fresh mount loads its thumbnail even after an unrelated save', async () => {
		await seedDiagram('e-mine');
		notifyDiagramSaved('someone-else');
		render(DiagramEmbedView, { props: makeProps({ embedId: 'e-mine' }) });
		expect(await screen.findByTestId('diagram-thumbnail')).toBeTruthy();
	});

	it('refreshes the thumbnail when the dock saves THIS diagram', async () => {
		const props = makeProps({ embedId: 'e-live' });
		render(DiagramEmbedView, { props });
		await screen.findByTestId('diagram-empty');

		await seedDiagram('e-live');
		notifyDiagramSaved('e-live');

		expect(await screen.findByTestId('diagram-thumbnail')).toBeTruthy();
		expect(screen.queryByTestId('diagram-empty')).toBeNull();
	});

	it('selected: Remove deletes the node but keeps the scene, so undo restores the drawing', async () => {
		await seedDiagram('e-gone');
		const props = makeProps({ embedId: 'e-gone', selected: true });
		render(DiagramEmbedView, { props });
		const stored = memory.size;

		await fireEvent.click(await screen.findByTestId('diagram-remove'));
		expect(props.deleteNode).toHaveBeenCalled();
		// Ctrl+Z re-inserts the node with the SAME embedId. Deleting the scene on
		// Remove left that restored node pointing at nothing — the drawing lost.
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(await getDiagramByOwner('e-gone')).toBeDefined();
		expect(memory.size).toBe(stored);
	});

	it('a removed embed is still cleaned up — by the orphan GC, past the undo grace', async () => {
		await seedDiagram('e-gone');
		const props = makeProps({ embedId: 'e-gone', selected: true });
		render(DiagramEmbedView, { props });
		await fireEvent.click(await screen.findByTestId('diagram-remove'));

		// No document references 'e-gone' any more; inside the grace it is spared…
		expect(await collectDiagramOrphans()).toBe(0);
		// …and once it has aged out, record + blobs go (no leak, FR-044).
		expect(await collectDiagramOrphans(Date.now() + ORPHAN_GRACE_MS + 1)).toBe(1);
		expect(await getDiagramByOwner('e-gone')).toBeUndefined();
		expect(memory.size).toBe(0);
	});
});

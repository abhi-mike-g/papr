// FR-044 excalidrawEmbed: an atom node whose `embedId` is the identity the
// diagrams record points at (ownerRef = embedId; scene + thumbnail in OPFS
// behind diagram-repo). This module stays light: the view renders the stored
// SVG thumbnail only — the Excalidraw island loads when the dock opens
// (NFR-01). Enter on the selected node opens the draw-alongside pane
// (FR-042); insertion eagerly creates the record with an empty scene.
import { Node, mergeAttributes } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';
import { svelteNodeView } from '../svelte-node-view.svelte';
import DiagramEmbedView from './DiagramEmbedView.svelte';
import { EMPTY_SCENE_JSON } from './empty-scene';
import { openDiagramDock } from '$lib/diagram/dock.svelte';
import { getDiagramByOwner, saveScene } from '$lib/persistence/diagram-repo';

declare module '@tiptap/core' {
	interface Commands<ReturnType> {
		excalidrawEmbed: {
			/** Insert a diagram embed at the cursor (FR-032/044). */
			insertDiagram: (attrs?: { embedId?: string }) => ReturnType;
		};
	}
}

/** Create the diagrams record for a fresh embed if it doesn't exist yet. */
export async function ensureDiagramRecord(embedId: string): Promise<void> {
	const existing = await getDiagramByOwner(embedId);
	if (existing) return;
	await saveScene({
		ownerRef: embedId,
		scene: new Blob([EMPTY_SCENE_JSON], { type: 'application/json' })
	});
}

export const ExcalidrawEmbed = Node.create({
	name: 'excalidrawEmbed',
	group: 'block',
	atom: true,
	draggable: true,

	addAttributes() {
		return { embedId: { default: '' } };
	},

	parseHTML() {
		return [
			{
				tag: 'div[data-type="excalidraw-embed"]',
				getAttrs: (element) => ({ embedId: element.getAttribute('data-embed-id') ?? '' })
			}
		];
	},

	renderHTML({ node }) {
		return [
			'div',
			mergeAttributes({
				'data-type': 'excalidraw-embed',
				'data-embed-id': node.attrs.embedId as string
			})
		];
	},

	addCommands() {
		return {
			insertDiagram:
				(attrs = {}) =>
				({ commands }) => {
					const embedId = attrs.embedId ?? crypto.randomUUID();
					// The record exists from birth (FR-044); the empty scene is a
					// hand-written constant, so no Excalidraw code loads here.
					void ensureDiagramRecord(embedId);
					return commands.insertContent({ type: this.name, attrs: { embedId } });
				}
		};
	},

	addKeyboardShortcuts() {
		return {
			// Enter on the node-selected embed opens the editor pane (FR-044 —
			// the keyboard twin of double-click; NFR-04).
			Enter: () => {
				const { selection } = this.editor.state;
				if (!(selection instanceof NodeSelection)) return false;
				if (selection.node.type.name !== this.name) return false;
				if (!this.editor.isEditable) return false;
				openDiagramDock(selection.node.attrs.embedId as string);
				return true;
			}
		};
	},

	addNodeView() {
		return svelteNodeView(DiagramEmbedView);
	}
});

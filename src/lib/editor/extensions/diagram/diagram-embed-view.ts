// FR-042/044 diagram embed, view-attached: the view-free node
// (`diagram-embed-node.ts`) upgraded with its Svelte NodeView, the open-on-
// Enter shortcut, and the insert command that eagerly creates the diagrams
// record. The dock, diagram-repo (Dexie), and — via the view — the Excalidraw
// island live here, deliberately OUT of the shared/export graph (NFR-01). The
// view renders the stored SVG thumbnail; the Excalidraw island loads only when
// the dock opens.
import { NodeSelection } from '@tiptap/pm/state';
import { ExcalidrawEmbed } from './diagram-embed-node';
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

export const ExcalidrawEmbedView = ExcalidrawEmbed.extend({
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

// Bridge between TipTap NodeViews and Svelte 5 components. The component gets
// one reactive `block` object (node/selected/editable) plus imperative
// helpers. History note (DR-008 guardrail): helpers use only public
// transaction APIs; continuous in-block edits pass `history: false`
// (`addToHistory` meta) so widget keystrokes don't flood the outer editor's
// undo stack — never any ProseMirror history internals.
import { mount, unmount, type Component } from 'svelte';
import type { Editor, NodeViewRenderer } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { NodeSelection } from '@tiptap/pm/state';

export interface BlockState {
	node: PMNode;
	selected: boolean;
	editable: boolean;
}

export interface BlockViewProps {
	block: BlockState;
	editor: Editor;
	updateAttributes(attrs: Record<string, unknown>, options?: { history?: boolean }): void;
	deleteNode(): void;
	/** Node-select this block in the outer editor (click-to-select widgets). */
	selectSelf(): void;
	/** Place the caret right after the node, back in the outer editor. */
	exitAfter(): void;
	/** Place the caret right before the node. */
	exitBefore(): void;
}

/**
 * Wrap a Svelte component as a TipTap NodeView for an atom block. Events
 * inside `[data-block-interactive]` are the widget's own (CodeMirror,
 * math-field, header controls) — ProseMirror must not handle them; drag/drop
 * stays with ProseMirror so `draggable` nodes keep working.
 */
export function svelteNodeView(component: Component<BlockViewProps>): NodeViewRenderer {
	return ({ editor, node, getPos }) => {
		const dom = document.createElement('div');
		dom.className = 'papr-nodeview';

		const block = $state<BlockState>({ node, selected: false, editable: editor.isEditable });
		const syncEditable = () => (block.editable = editor.isEditable);
		editor.on('update', syncEditable);

		const props: BlockViewProps = {
			block,
			editor,
			updateAttributes(attrs, options = {}) {
				const pos = getPos();
				if (pos === undefined) return;
				const tr = editor.state.tr.setNodeMarkup(pos, undefined, {
					...block.node.attrs,
					...attrs
				});
				if (options.history === false) tr.setMeta('addToHistory', false);
				editor.view.dispatch(tr);
			},
			deleteNode() {
				const pos = getPos();
				if (pos === undefined) return;
				editor.view.dispatch(editor.state.tr.delete(pos, pos + block.node.nodeSize));
				editor.commands.focus();
			},
			selectSelf() {
				const pos = getPos();
				if (pos === undefined) return;
				editor.view.dispatch(
					editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, pos))
				);
				editor.view.focus();
			},
			exitAfter() {
				const pos = getPos();
				if (pos === undefined) return;
				const target = Math.min(pos + block.node.nodeSize, editor.state.doc.content.size);
				// Selection first, then a SYNCHRONOUS focus: tiptap's focus()
				// defers to requestAnimationFrame, and a keystroke in that gap
				// would still land in the widget (keyboard exit is NFR-04).
				editor.chain().setTextSelection(target).run();
				editor.view.focus();
			},
			exitBefore() {
				const pos = getPos();
				if (pos === undefined) return;
				editor.chain().setTextSelection(Math.max(pos, 0)).run();
				editor.view.focus();
			}
		};

		const instance = mount(component, { target: dom, props });

		return {
			dom,
			update(next) {
				if (next.type.name !== block.node.type.name) return false;
				block.node = next;
				return true;
			},
			selectNode() {
				block.selected = true;
			},
			deselectNode() {
				block.selected = false;
			},
			stopEvent(event) {
				if (event.type.startsWith('drag') || event.type === 'drop') return false;
				const target = event.target;
				return target instanceof Element && !!target.closest('[data-block-interactive]');
			},
			ignoreMutation() {
				// The widget owns its DOM entirely — PM must never re-parse it.
				return true;
			},
			destroy() {
				editor.off('update', syncEditable);
				unmount(instance);
			}
		};
	};
}

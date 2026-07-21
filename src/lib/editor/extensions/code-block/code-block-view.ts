// FR-061 code block, view-attached: the view-free node (`code-block-node.ts`)
// upgraded with its Svelte NodeView. Kept separate so the export worker bundles
// the schema without CodeMirror or the Svelte runtime (NFR-01); CodeMirror
// still loads lazily from within the view itself.
import { PaprCodeBlock } from './code-block-node';
import { svelteNodeView } from '../svelte-node-view.svelte';
import CodeBlockView from './CodeBlockView.svelte';

export const PaprCodeBlockView = PaprCodeBlock.extend({
	addNodeView() {
		return svelteNodeView(CodeBlockView);
	}
});

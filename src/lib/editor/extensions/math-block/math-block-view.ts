// FR-060 math block, view-attached: the view-free node (`math-block-node.ts`)
// upgraded with its Svelte NodeView. Kept separate so the export worker bundles
// the schema without MathLive/KaTeX or the Svelte runtime (NFR-01). MathLive
// and KaTeX still load lazily from within the view itself.
import { PaprMathBlock } from './math-block-node';
import { svelteNodeView } from '../svelte-node-view.svelte';
import MathBlockView from './MathBlockView.svelte';

export const PaprMathBlockView = PaprMathBlock.extend({
	addNodeView() {
		return svelteNodeView(MathBlockView);
	}
});

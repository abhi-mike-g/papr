<script lang="ts">
	// CMP-04 Inspector (FR-023, INT-01): synopsis (editable, debounced persist),
	// label picker over the project's labels (§5), status chip, and the real
	// snapshots section (FR-080/081, CMP-15). Empty state when nothing selected.
	import StatusChip from '$lib/shared/StatusChip.svelte';
	import LabelPicker from './LabelPicker.svelte';
	import SnapshotSection from '$lib/snapshots/SnapshotSection.svelte';
	import type {
		DocStatus,
		DocumentId,
		DocumentRecord,
		LabelColor,
		ProjectLabel,
		SnapshotId,
		SnapshotRecord
	} from '$lib/shared/types';

	let {
		doc,
		labels,
		snapshots,
		onPatch,
		onCreateLabel,
		onTakeSnapshot,
		onCompare,
		onRevert
	}: {
		doc: DocumentRecord | null;
		labels: ProjectLabel[];
		snapshots: SnapshotRecord[];
		onPatch: (
			id: DocumentId,
			patch: Partial<Pick<DocumentRecord, 'synopsis' | 'label' | 'status'>>
		) => void;
		/** Create a label and assign it to the document (inline "new label"). */
		onCreateLabel: (id: DocumentId, name: string, color: LabelColor) => void;
		onTakeSnapshot: (label: string | null) => void;
		onCompare: (id: SnapshotId) => void;
		onRevert: (id: SnapshotId) => void;
	} = $props();

	// Local draft, reseeded only when the DOCUMENT changes — reseeding on every
	// record refresh would clobber in-flight typing.
	let seededId = $state<DocumentId | null>(null);
	let synopsis = $state('');

	$effect(() => {
		if (doc?.id === seededId) return;
		flushSynopsis();
		seededId = doc?.id ?? null;
		synopsis = doc?.synopsis ?? '';
	});

	// Debounced synopsis persist (mirrors the editor's 500 ms content debounce),
	// flushed on document switch and unmount so no edit is lost.
	let pending: { id: DocumentId; synopsis: string } | null = null;
	let timer: ReturnType<typeof setTimeout> | null = null;

	function flushSynopsis() {
		if (timer !== null) clearTimeout(timer);
		timer = null;
		if (!pending) return;
		const { id, synopsis: value } = pending;
		pending = null;
		onPatch(id, { synopsis: value });
	}

	function scheduleSynopsis(id: DocumentId, value: string) {
		if (pending && pending.id !== id) flushSynopsis();
		pending = { id, synopsis: value };
		if (timer !== null) clearTimeout(timer);
		timer = setTimeout(flushSynopsis, 500);
	}

	$effect(() => () => flushSynopsis());
</script>

<div class="flex min-h-0 grow flex-col overflow-auto p-3" data-testid="inspector">
	{#if !doc}
		<p style="color: var(--text-soft); font-size: var(--fs-200);" data-testid="inspector-empty">
			Nothing selected
		</p>
	{:else}
		<h2 class="mb-2 font-bold break-words" style="font-size: var(--fs-300);">
			{doc.title}
		</h2>

		<section class="mb-4">
			<h3 class="sect">Synopsis</h3>
			<textarea
				class="synopsis"
				rows="5"
				placeholder="What happens here?"
				aria-label="Synopsis"
				data-testid="inspector-synopsis"
				bind:value={synopsis}
				oninput={() => doc && scheduleSynopsis(doc.id, synopsis)}
				onblur={flushSynopsis}
			></textarea>
		</section>

		<section class="mb-4">
			<h3 class="sect">Label</h3>
			<LabelPicker
				{labels}
				selected={doc.label}
				onSelect={(id) => onPatch(doc.id, { label: id })}
				onCreate={(name, color) => onCreateLabel(doc.id, name, color)}
			/>
		</section>

		<section class="mb-4">
			<h3 class="sect">Status</h3>
			<StatusChip
				status={doc.status}
				onCycle={(next: DocStatus) => onPatch(doc.id, { status: next })}
			/>
		</section>

		<section>
			<h3 class="sect">Snapshots</h3>
			<SnapshotSection {snapshots} onTake={onTakeSnapshot} {onCompare} {onRevert} />
		</section>
	{/if}
</div>

<style>
	.sect {
		margin-bottom: 0.35rem;
		color: var(--text-soft);
		font-family: var(--font-mono);
		font-size: var(--fs-100);
		text-transform: uppercase;
		letter-spacing: 0.08em;
	}
	.synopsis {
		display: block;
		width: 100%;
		padding: 0.4rem 0.5rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--bg);
		color: var(--text);
		font-family: var(--font-ui);
		font-size: var(--fs-200);
		line-height: var(--lh-normal);
		resize: vertical;
	}
</style>

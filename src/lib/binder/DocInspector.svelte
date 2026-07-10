<script lang="ts">
	// CMP-04 Inspector (FR-023, INT-01): synopsis (editable, debounced persist),
	// label, status chip, and the snapshots section stubbed with an empty state
	// (snapshots land in Phase 7). Empty state when nothing is selected.
	import StatusChip from '$lib/shared/StatusChip.svelte';
	import type { DocStatus, DocumentId, DocumentRecord } from '$lib/shared/types';

	let {
		doc,
		onPatch
	}: {
		doc: DocumentRecord | null;
		onPatch: (
			id: DocumentId,
			patch: Partial<Pick<DocumentRecord, 'synopsis' | 'label' | 'status'>>
		) => void;
	} = $props();

	// Local drafts, reseeded only when the DOCUMENT changes — reseeding on every
	// record refresh would clobber in-flight typing.
	let seededId = $state<DocumentId | null>(null);
	let synopsis = $state('');
	let label = $state('');

	$effect(() => {
		if (doc?.id === seededId) return;
		flushSynopsis();
		seededId = doc?.id ?? null;
		synopsis = doc?.synopsis ?? '';
		label = doc?.label ?? '';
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

	function commitLabel() {
		if (!doc) return;
		const trimmed = label.trim();
		onPatch(doc.id, { label: trimmed === '' ? null : trimmed });
	}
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
			<input
				class="label-input"
				type="text"
				placeholder="e.g. subplot, POV…"
				aria-label="Label"
				data-testid="inspector-label"
				bind:value={label}
				onblur={commitLabel}
				onkeydown={(e) => {
					if (e.key === 'Enter') commitLabel();
				}}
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
			<p style="color: var(--text-soft); font-size: var(--fs-200);" data-testid="snapshots-empty">
				No snapshots yet. Versions of this document will appear here.
			</p>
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
	.synopsis,
	.label-input {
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
	}
	.synopsis {
		resize: vertical;
	}
</style>

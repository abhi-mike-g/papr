<script lang="ts">
	// Rename a project (FR-004). Small modal with a prefilled input; Enter or Save
	// commits a non-empty name, Esc/Cancel closes.
	import { untrack } from 'svelte';
	import Modal from '$lib/shared/Modal.svelte';

	let {
		initialName,
		onSave,
		onClose
	}: {
		initialName: string;
		onSave: (name: string) => void;
		onClose: () => void;
	} = $props();

	// Seed the editable copy once; the dialog is mounted fresh per open.
	let value = $state(untrack(() => initialName));
	const trimmed = $derived(value.trim());

	function submit(event: SubmitEvent) {
		event.preventDefault();
		if (trimmed === '') return;
		onSave(trimmed);
	}
</script>

<Modal title="Rename project" {onClose} testid="rename-dialog">
	<form onsubmit={submit}>
		<h2 class="mb-3 font-bold" style="font-size: var(--fs-400);">Rename project</h2>
		<label class="block">
			<span class="sr-only">Project name</span>
			<input
				class="field"
				type="text"
				bind:value
				aria-label="Project name"
				data-testid="rename-input"
			/>
		</label>
		<div class="mt-4 flex justify-end gap-2">
			<button type="button" class="btn" onclick={onClose}>Cancel</button>
			<button type="submit" class="btn primary" disabled={trimmed === ''} data-testid="rename-save"
				>Save</button
			>
		</div>
	</form>
</Modal>

<style>
	.field {
		width: 100%;
		padding: 0.5rem 0.6rem;
		background: var(--bg);
		border: 1px solid var(--border);
		border-radius: var(--radius);
		color: var(--text);
		font-family: var(--font-ui);
		font-size: var(--fs-300);
	}
	.btn {
		padding: 0.45rem 0.9rem;
		border-radius: var(--radius);
		border: 1px solid var(--border);
		background: var(--fill);
		color: var(--text);
		font-size: var(--fs-300);
		cursor: pointer;
	}
	.btn.primary {
		background: var(--accent);
		border-color: var(--accent);
		color: var(--surface);
	}
	.btn:disabled {
		opacity: 0.5;
		cursor: default;
	}
	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		padding: 0;
		margin: -1px;
		overflow: hidden;
		clip: rect(0, 0, 0, 0);
		white-space: nowrap;
		border: 0;
	}
</style>

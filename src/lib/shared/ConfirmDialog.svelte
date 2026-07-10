<script lang="ts">
	// Confirmation modal — used for delete (FR-004 "delete confirms").
	import Modal from '$lib/shared/Modal.svelte';

	let {
		title,
		message,
		confirmLabel = 'Confirm',
		danger = false,
		onConfirm,
		onClose
	}: {
		title: string;
		message: string;
		confirmLabel?: string;
		danger?: boolean;
		onConfirm: () => void;
		onClose: () => void;
	} = $props();
</script>

<Modal {title} {onClose} testid="confirm-dialog">
	<h2 class="mb-2 font-bold" style="font-size: var(--fs-400);">{title}</h2>
	<p class="mb-4" style="color: var(--text-soft); font-size: var(--fs-300);">{message}</p>
	<div class="flex justify-end gap-2">
		<button type="button" class="btn" onclick={onClose}>Cancel</button>
		<button type="button" class="btn" class:danger data-testid="confirm-accept" onclick={onConfirm}
			>{confirmLabel}</button
		>
	</div>
</Modal>

<style>
	.btn {
		padding: 0.45rem 0.9rem;
		border-radius: var(--radius);
		border: 1px solid var(--border);
		background: var(--fill);
		color: var(--text);
		font-size: var(--fs-300);
		cursor: pointer;
	}
	.btn.danger {
		background: var(--status-todo);
		border-color: var(--status-todo);
		color: var(--surface);
	}
</style>

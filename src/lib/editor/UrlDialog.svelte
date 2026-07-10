<script lang="ts">
	// URL prompt for link/image insertion — a token-styled modal following
	// CMP-16's conventions (focus trapped, Esc/backdrop close, keyboard
	// reachable) instead of window.prompt(). `onClear` (link editing) renders a
	// "Remove" action so an existing link can be cleared.
	import Modal from '$lib/shared/Modal.svelte';

	let {
		title,
		label = 'URL',
		initial = '',
		confirmLabel = 'Save',
		clearLabel = 'Remove link',
		onSubmit,
		onClear,
		onClose
	}: {
		title: string;
		label?: string;
		initial?: string;
		confirmLabel?: string;
		clearLabel?: string;
		onSubmit: (url: string) => void;
		onClear?: () => void;
		onClose: () => void;
	} = $props();

	// The dialog is mounted fresh per open, so seeding from `initial` once is
	// the intended semantics (not a missed reactive read).
	// svelte-ignore state_referenced_locally
	let value = $state(initial);
	const trimmed = $derived(value.trim());

	function submit(event: SubmitEvent) {
		event.preventDefault();
		if (trimmed === '') {
			// An emptied URL on an editable link means "clear it" (parity with
			// the Remove action); otherwise there is nothing to insert.
			if (onClear) onClear();
			return;
		}
		onSubmit(trimmed);
	}
</script>

<Modal {title} {onClose} testid="url-dialog">
	<h2 class="mb-3 font-bold" style="font-size: var(--fs-400);">{title}</h2>
	<form onsubmit={submit}>
		<label class="mb-1 block" style="color: var(--text-soft); font-size: var(--fs-200);">
			{label}
			<input
				class="input mt-1"
				type="url"
				bind:value
				placeholder="https://"
				data-testid="url-dialog-input"
			/>
		</label>
		<div class="mt-4 flex items-center gap-2">
			{#if onClear}
				<button type="button" class="btn danger" data-testid="url-dialog-clear" onclick={onClear}>
					{clearLabel}
				</button>
			{/if}
			<div class="grow"></div>
			<button type="button" class="btn" onclick={onClose}>Cancel</button>
			<button
				type="submit"
				class="btn primary"
				disabled={trimmed === '' && !onClear}
				data-testid="url-dialog-save"
			>
				{confirmLabel}
			</button>
		</div>
	</form>
</Modal>

<style>
	.input {
		display: block;
		width: 100%;
		padding: 0.45rem 0.6rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--bg);
		color: var(--text);
		font-family: var(--font-mono);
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
	.btn.danger {
		color: var(--status-todo);
	}
	.btn:disabled {
		opacity: 0.4;
		cursor: default;
	}
</style>

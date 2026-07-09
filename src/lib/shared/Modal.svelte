<script lang="ts">
	// Accessible modal primitive (NFR-04): role=dialog + aria-modal, focus trapped
	// inside, Esc and backdrop close, focus restored to the opener on close. Reused
	// by the +New chooser and the dashboard dialogs.
	import type { Snippet } from 'svelte';

	let {
		title,
		onClose,
		children,
		testid,
		maxWidth = '28rem'
	}: {
		title: string;
		onClose: () => void;
		children: Snippet;
		testid?: string;
		maxWidth?: string;
	} = $props();

	let dialog: HTMLDivElement;
	let opener: HTMLElement | null = null;

	function focusable(): HTMLElement[] {
		return Array.from(
			dialog.querySelectorAll<HTMLElement>(
				'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
			)
		);
	}

	function onKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			event.stopPropagation();
			onClose();
			return;
		}
		if (event.key !== 'Tab') return;
		const items = focusable();
		if (items.length === 0) {
			event.preventDefault();
			dialog.focus();
			return;
		}
		const first = items[0];
		const last = items[items.length - 1];
		const current = document.activeElement;
		if (event.shiftKey && current === first) {
			event.preventDefault();
			last.focus();
		} else if (!event.shiftKey && current === last) {
			event.preventDefault();
			first.focus();
		}
	}

	$effect(() => {
		opener = document.activeElement as HTMLElement | null;
		const items = focusable();
		(items[0] ?? dialog).focus();
		return () => opener?.focus?.();
	});
</script>

<div class="root" data-testid={testid}>
	<button type="button" class="backdrop" aria-label="Close dialog" tabindex="-1" onclick={onClose}
	></button>
	<div
		bind:this={dialog}
		class="dialog"
		role="dialog"
		aria-modal="true"
		aria-label={title}
		tabindex="-1"
		style="max-width: {maxWidth};"
		onkeydown={onKeydown}
	>
		{@render children()}
	</div>
</div>

<style>
	.root {
		position: fixed;
		inset: 0;
		z-index: 50;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 1rem;
	}
	.backdrop {
		position: absolute;
		inset: 0;
		border: none;
		padding: 0;
		background: var(--scrim);
		cursor: default;
	}
	.dialog {
		position: relative;
		width: 100%;
		background: var(--surface);
		color: var(--text);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		box-shadow: var(--shadow-2);
		padding: 1.25rem;
		outline: none;
	}
</style>

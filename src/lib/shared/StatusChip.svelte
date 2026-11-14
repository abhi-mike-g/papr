<script lang="ts">
	// CMP-09 Status chip — the one component used everywhere status appears
	// (binder rows, inspector, corkboard). Click advances the cycle (INT-04).
	// Status is never signaled by color alone: the chip always pairs the dot
	// with the text label (NFR-04).
	import { STATUS_META, nextStatus } from './status';
	import type { DocStatus } from './types';

	let {
		status,
		onCycle,
		compact = false
	}: {
		status: DocStatus;
		/** Called with the next status in the cycle; the owner persists it. */
		onCycle?: (next: DocStatus) => void;
		/** Dot + short label sizing for dense rows (binder). */
		compact?: boolean;
	} = $props();

	const meta = $derived(STATUS_META[status]);
</script>

<button
	type="button"
	class="chip"
	class:compact
	disabled={!onCycle}
	data-status={status}
	data-testid="status-chip"
	aria-label={onCycle
		? `Status: ${meta.label}. Click to set ${STATUS_META[nextStatus(status)].label}.`
		: `Status: ${meta.label}`}
	title={onCycle ? `Status: ${meta.label} — click to cycle` : `Status: ${meta.label}`}
	onclick={(event) => {
		// Cycling must not also trigger the row/card the chip sits in (INT-04).
		event.stopPropagation();
		onCycle?.(nextStatus(status));
	}}
>
	<span class="dot" style="background: {meta.token};" aria-hidden="true"></span>
	<span class="label">{meta.label}</span>
</button>

<style>
	.chip {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.15rem 0.5rem;
		border: 1px solid var(--border);
		border-radius: 999px;
		background: var(--fill);
		color: var(--text);
		font-family: var(--font-mono);
		font-size: var(--fs-100);
		line-height: 1.4;
		cursor: pointer;
		transition: background 0.1s ease;
	}
	.chip:hover:not(:disabled) {
		background: var(--accent-soft);
	}
	.chip:disabled {
		cursor: default;
	}
	.chip.compact {
		padding: 0.05rem 0.4rem;
	}
	.dot {
		width: 0.5rem;
		height: 0.5rem;
		border-radius: 999px;
		flex: none;
	}
</style>

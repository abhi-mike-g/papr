<script lang="ts">
	// Storage (FR-111, DR-011): durability state + a request action, a usage
	// estimate, and the app-global LaTeX package cache with a clear action. All
	// numbers come from the real StorageManager / repositories — never assumed.
	import SettingRow from './SettingRow.svelte';
	import { getDurabilityState, refreshDurability } from '$lib/workspace/durability.svelte';
	import { getStorageEstimate } from '$lib/persistence/persist';
	import { cacheTotalSize, clearPackageCache } from '$lib/persistence/tex-cache-repo';

	let { flashId = null }: { flashId?: string | null } = $props();

	const durability = getDurabilityState();
	let estimate = $state<{ usage: number; quota: number } | null>(null);
	let cacheBytes = $state(0);
	let requesting = $state(false);
	let clearing = $state(false);

	async function refresh() {
		estimate = await getStorageEstimate();
		cacheBytes = await cacheTotalSize();
	}
	$effect(() => {
		void refresh();
	});

	function fmt(bytes: number): string {
		if (bytes < 1024) return `${bytes} B`;
		const units = ['KB', 'MB', 'GB'];
		let value = bytes / 1024;
		let i = 0;
		while (value >= 1024 && i < units.length - 1) {
			value /= 1024;
			i++;
		}
		return `${value.toFixed(value < 10 ? 1 : 0)} ${units[i]}`;
	}

	const DURABILITY_LABEL: Record<string, string> = {
		checking: 'Checking…',
		persisted: 'Granted — your data will not be evicted',
		'best-effort': 'Best-effort — may be evicted under storage pressure',
		unsupported: 'Not supported by this browser'
	};

	async function requestDurable() {
		requesting = true;
		try {
			await refreshDurability();
		} finally {
			requesting = false;
		}
	}
	async function clearCache() {
		clearing = true;
		try {
			await clearPackageCache();
			await refresh();
		} finally {
			clearing = false;
		}
	}
</script>

<SettingRow
	id="durability"
	label="Durable storage"
	description="Persistent storage keeps the browser from evicting your data under pressure."
	flash={flashId === 'durability'}
>
	{#snippet control()}
		<span class="status" data-testid="durability-state" data-state={durability.state}>
			{DURABILITY_LABEL[durability.state]}
		</span>
		{#if durability.state === 'best-effort'}
			<button
				type="button"
				class="mini"
				disabled={requesting}
				data-testid="request-persist"
				onclick={requestDurable}
			>
				{requesting ? 'Requesting…' : 'Request'}
			</button>
		{/if}
	{/snippet}
</SettingRow>

<SettingRow
	id="usage"
	label="Storage usage"
	description="Estimated space your local data occupies in this browser."
	flash={flashId === 'usage'}
>
	{#snippet control()}
		<span class="num" data-testid="usage-estimate">
			{#if estimate}
				{fmt(estimate.usage)}{#if estimate.quota > 0}&nbsp;/&nbsp;{fmt(estimate.quota)}{/if}
			{:else}
				—
			{/if}
		</span>
	{/snippet}
</SettingRow>

<SettingRow
	id="latex-cache"
	label="LaTeX package cache"
	description="Packages fetched on demand and cached locally. Clearing is safe — a later compile re-fetches what it needs."
	flash={flashId === 'latex-cache'}
>
	{#snippet control()}
		<span class="num" data-testid="cache-size">{fmt(cacheBytes)}</span>
		<button
			type="button"
			class="mini"
			disabled={clearing || cacheBytes === 0}
			data-testid="clear-cache"
			onclick={clearCache}
		>
			{clearing ? 'Clearing…' : 'Clear'}
		</button>
	{/snippet}
</SettingRow>

<style>
	.status {
		font-size: var(--fs-200);
		color: var(--text-soft);
	}
	.status[data-state='persisted'] {
		color: var(--status-complete);
	}
	.num {
		font-family: var(--font-mono);
		font-size: var(--fs-200);
		color: var(--text-soft);
	}
	.mini {
		padding: 0.3rem 0.6rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--fill);
		color: var(--text);
		font-size: var(--fs-200);
		cursor: pointer;
	}
	.mini:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}
</style>

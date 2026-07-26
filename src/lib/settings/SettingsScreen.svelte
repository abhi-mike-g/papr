<script lang="ts">
	// Settings screen (FR-120, SCR-09): side nav · main form spine · global
	// search across all sections · live preview that appears only after a
	// change. Its own lean two-pane layout in the shared visual grammar (NFR-05).
	import { tick } from 'svelte';
	import { resolve } from '$app/paths';
	import AppearanceSettings from './AppearanceSettings.svelte';
	import TypesettingSettings from './TypesettingSettings.svelte';
	import KeybindingsSettings from './KeybindingsSettings.svelte';
	import ExportSettings from './ExportSettings.svelte';
	import StorageSettings from './StorageSettings.svelte';
	import LocalFirstSettings from './LocalFirstSettings.svelte';
	import SettingsPreview from './SettingsPreview.svelte';
	import { SETTING_SECTIONS, searchSettings, type SettingSectionId } from './settings-model';

	let active = $state<SettingSectionId>('appearance');
	let query = $state('');
	let previewVisible = $state(false);
	let flashId = $state<string | null>(null);

	const results = $derived(searchSettings(query));
	const SECTION_LABEL = $derived(
		SETTING_SECTIONS.find((s) => s.id === active)?.label ?? 'Settings'
	);

	// Only appearance changes drive the typographic live preview (FR-120).
	function onAppearanceChanged() {
		previewVisible = true;
	}

	async function goToEntry(section: SettingSectionId, id: string) {
		active = section;
		query = '';
		flashId = id;
		await tick();
		document.getElementById(id)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
		setTimeout(() => (flashId = null), 1500);
	}
</script>

<div class="settings" data-testid="settings-screen">
	<header class="topbar">
		<a class="back" href={resolve('/')} data-testid="settings-back" aria-label="Back to projects">
			← papr
		</a>
		<h1 class="title">Settings</h1>
		<div class="search">
			<label class="sr-only" for="settings-search">Search settings</label>
			<input
				id="settings-search"
				type="search"
				class="search-input"
				placeholder="Search settings…"
				data-testid="settings-search"
				bind:value={query}
			/>
			{#if query.trim() !== ''}
				<ul class="results" role="listbox" aria-label="Search results" data-testid="search-results">
					{#each results as entry (entry.id)}
						<li>
							<button
								type="button"
								class="result"
								role="option"
								aria-selected="false"
								data-testid={`search-result-${entry.id}`}
								onclick={() => goToEntry(entry.section, entry.id)}
							>
								<span class="r-label">{entry.label}</span>
								<span class="r-desc">{entry.description}</span>
							</button>
						</li>
					{:else}
						<li class="empty" data-testid="search-empty">No settings match “{query}”.</li>
					{/each}
				</ul>
			{/if}
		</div>
	</header>

	<div class="body">
		<nav class="nav" aria-label="Settings sections">
			{#each SETTING_SECTIONS as section (section.id)}
				<button
					type="button"
					class="nav-item"
					class:on={active === section.id}
					aria-current={active === section.id ? 'page' : undefined}
					data-testid={`nav-${section.id}`}
					onclick={() => (active = section.id)}
				>
					<span class="glyph" aria-hidden="true">{section.glyph}</span>
					{section.label}
				</button>
			{/each}
		</nav>

		<main class="main" aria-label={SECTION_LABEL}>
			<h2 class="section-title">{SECTION_LABEL}</h2>
			{#if active === 'appearance'}
				<AppearanceSettings {flashId} onChanged={onAppearanceChanged} />
				{#if previewVisible}
					<SettingsPreview />
				{/if}
			{:else if active === 'typesetting'}
				<TypesettingSettings {flashId} onChanged={() => {}} />
			{:else if active === 'keybindings'}
				<KeybindingsSettings {flashId} onChanged={() => {}} />
			{:else if active === 'export'}
				<ExportSettings {flashId} onChanged={() => {}} />
			{:else if active === 'storage'}
				<StorageSettings {flashId} />
			{:else}
				<LocalFirstSettings {flashId} />
			{/if}
		</main>
	</div>
</div>

<style>
	.settings {
		display: flex;
		flex-direction: column;
		height: 100%;
		background: var(--bg);
		color: var(--text);
	}
	.topbar {
		display: flex;
		align-items: center;
		gap: 1rem;
		padding: 0.6rem 1rem;
		border-bottom: 1px solid var(--border);
		background: var(--surface);
	}
	.back {
		color: var(--text-soft);
		text-decoration: none;
		font-size: var(--fs-200);
		white-space: nowrap;
	}
	.back:hover {
		color: var(--text);
	}
	.title {
		font-weight: 700;
		font-size: var(--fs-400);
	}
	.search {
		position: relative;
		margin-left: auto;
		width: min(22rem, 40vw);
	}
	.search-input {
		width: 100%;
		padding: 0.35rem 0.6rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--bg);
		color: var(--text);
		font-size: var(--fs-200);
	}
	.results {
		position: absolute;
		top: calc(100% + 4px);
		right: 0;
		left: 0;
		z-index: 30;
		margin: 0;
		padding: 4px;
		list-style: none;
		max-height: 60vh;
		overflow-y: auto;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--surface);
		box-shadow: var(--shadow-2);
	}
	.result {
		display: flex;
		flex-direction: column;
		width: 100%;
		text-align: left;
		padding: 0.4rem 0.55rem;
		border-radius: var(--radius-sm);
		cursor: pointer;
	}
	.result:hover {
		background: var(--fill);
	}
	.r-label {
		font-size: var(--fs-300);
	}
	.r-desc {
		color: var(--text-soft);
		font-size: var(--fs-100);
	}
	.empty {
		padding: 0.5rem 0.55rem;
		color: var(--text-soft);
		font-size: var(--fs-200);
	}
	.body {
		display: flex;
		flex: 1;
		min-height: 0;
	}
	.nav {
		flex: none;
		width: 12.5rem;
		padding: 0.75rem;
		border-right: 1px solid var(--border);
		background: var(--surface);
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
		overflow-y: auto;
	}
	.nav-item {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.4rem 0.6rem;
		border-radius: var(--radius);
		text-align: left;
		color: var(--text-soft);
		font-size: var(--fs-300);
		cursor: pointer;
	}
	.nav-item:hover {
		background: var(--fill);
		color: var(--text);
	}
	.nav-item.on {
		background: var(--accent-soft);
		color: var(--text);
	}
	.glyph {
		width: 1.1rem;
		text-align: center;
		font-family: var(--font-mono);
	}
	.main {
		flex: 1;
		min-width: 0;
		overflow-y: auto;
		padding: 1.5rem clamp(1rem, 4vw, 2.5rem);
	}
	.section-title {
		font-weight: 700;
		font-size: var(--fs-500);
		margin-bottom: 1rem;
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

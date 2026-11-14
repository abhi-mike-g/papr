<script lang="ts">
	// CMP-19 font picker (FR-034 ribbon / FR-121 settings). One component, one
	// catalog: grouped by category, each option previewed IN ITS OWN FACE
	// (lazy-loaded when scrolled into view — NFR-01), searchable,
	// keyboard-navigable (arrows/Enter/Esc, NFR-04), reflects the current value,
	// "Default" clears the mark / resets to Comfortaa. Token-styled.
	import { FONT_CATEGORIES, fontById, fontsByCategory, type FontEntry } from './catalog';
	import { loadFont } from './font-loader.svelte';

	let {
		value = null,
		onSelect,
		defaultLabel = 'Default',
		label = 'Font'
	}: {
		value?: string | null;
		onSelect: (id: string | null) => void;
		defaultLabel?: string;
		label?: string;
	} = $props();

	let open = $state(false);
	let query = $state('');
	let activeIndex = $state(0);
	let root: HTMLDivElement;
	let listEl = $state<HTMLDivElement | null>(null);

	const current = $derived(fontById(value));
	const q = $derived(query.trim().toLowerCase());

	// Filtered groups + a flat selectable list ([null=Default, ...ids]) for
	// keyboard nav across category boundaries.
	const groups = $derived(
		FONT_CATEGORIES.map((cat) => ({
			...cat,
			fonts: fontsByCategory(cat.id).filter((f) => f.name.toLowerCase().includes(q))
		})).filter((g) => g.fonts.length > 0)
	);
	const flat = $derived<(string | null)[]>([
		null,
		...groups.flatMap((g) => g.fonts.map((f) => f.id))
	]);

	function openMenu() {
		open = true;
		query = '';
		const idx = flat.indexOf(value ?? null);
		activeIndex = idx >= 0 ? idx : 0;
		if (value) void loadFont(value); // show the current face
	}

	function onQueryInput(event: Event & { currentTarget: HTMLInputElement }) {
		query = event.currentTarget.value;
		// Re-aim the highlight on every keystroke. Left alone it keeps its old
		// index, which after filtering usually points past the end of the list —
		// and Enter would then fall through to Default, clearing the font the
		// writer was searching for. Searching highlights the first match.
		const selected = flat.indexOf(value ?? null);
		activeIndex = q !== '' && flat.length > 1 ? 1 : Math.max(selected, 0);
	}
	function pick(id: string | null) {
		onSelect(id);
		open = false;
	}

	function onKey(event: KeyboardEvent) {
		if (event.key === 'ArrowDown') {
			event.preventDefault();
			activeIndex = Math.min(activeIndex + 1, flat.length - 1);
			scrollActiveIntoView();
		} else if (event.key === 'ArrowUp') {
			event.preventDefault();
			activeIndex = Math.max(activeIndex - 1, 0);
			scrollActiveIntoView();
		} else if (event.key === 'Enter') {
			event.preventDefault();
			pick(flat[activeIndex] ?? null);
		} else if (event.key === 'Escape') {
			open = false;
		}
	}

	function scrollActiveIntoView() {
		try {
			listEl
				?.querySelector<HTMLElement>(`[data-flat="${activeIndex}"]`)
				?.scrollIntoView({ block: 'nearest' });
		} catch {
			// jsdom (and other environments) don't implement scrollIntoView.
		}
	}

	// Lazy in-face previews: load a font when its option scrolls into view. The
	// option's own style already carries the stack; this only triggers the woff2
	// fetch. Skipped where IntersectionObserver is absent (jsdom/tests).
	function preview(node: HTMLElement, id: string) {
		if (typeof IntersectionObserver === 'undefined') return;
		const io = new IntersectionObserver(
			(entries) => {
				if (entries.some((e) => e.isIntersecting)) {
					void loadFont(id);
					io.disconnect();
				}
			},
			{ root: listEl }
		);
		io.observe(node);
		return { destroy: () => io.disconnect() };
	}

	function onWindowPointerDown(event: PointerEvent) {
		if (open && !root.contains(event.target as Node)) open = false;
	}

	function flatIndexOf(id: string): number {
		return flat.indexOf(id);
	}
</script>

<svelte:window
	onpointerdown={onWindowPointerDown}
	onkeydown={(e) => {
		if (e.key === 'Escape' && open) open = false;
	}}
/>

<div class="fp" bind:this={root}>
	<button
		type="button"
		class="trigger"
		aria-haspopup="listbox"
		aria-expanded={open}
		aria-label={label}
		data-testid="font-picker"
		onclick={() => (open ? (open = false) : openMenu())}
	>
		<span class="tname" style={current ? `font-family: ${current.stack}` : undefined}>
			{current?.name ?? defaultLabel}
		</span>
		<span class="caret" aria-hidden="true">▾</span>
	</button>

	{#if open}
		<div class="pop">
			<input
				type="search"
				class="search"
				placeholder="Search fonts…"
				aria-label="Search fonts"
				data-testid="font-search"
				value={query}
				oninput={onQueryInput}
				onkeydown={onKey}
			/>
			<div class="list" role="listbox" aria-label={label} bind:this={listEl}>
				<button
					type="button"
					class="opt"
					class:active={activeIndex === 0}
					class:sel={value == null}
					role="option"
					aria-selected={value == null}
					data-flat="0"
					data-testid="font-option-default"
					onclick={() => pick(null)}
				>
					{defaultLabel}
					{#if value == null}<span class="tick" aria-hidden="true">✓</span>{/if}
				</button>
				{#each groups as group (group.id)}
					<div class="ghead" role="presentation">{group.label}</div>
					{#each group.fonts as font (font.id)}
						{@const idx = flatIndexOf(font.id)}
						<button
							type="button"
							class="opt"
							class:active={activeIndex === idx}
							class:sel={value === font.id}
							role="option"
							aria-selected={value === font.id}
							data-flat={idx}
							data-testid={`font-option-${font.id}`}
							style={`font-family: ${(font as FontEntry).stack}`}
							use:preview={font.id}
							onclick={() => pick(font.id)}
						>
							{font.name}
							{#if value === font.id}<span class="tick" aria-hidden="true">✓</span>{/if}
						</button>
					{/each}
				{:else}
					<div class="empty" data-testid="font-empty">No fonts match “{query}”.</div>
				{/each}
			</div>
		</div>
	{/if}
</div>

<style>
	.fp {
		position: relative;
	}
	.trigger {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		max-width: 11rem;
		padding: 0.2rem 0.5rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--surface);
		color: var(--text);
		font-size: var(--fs-200);
		cursor: pointer;
	}
	.trigger:hover {
		background: var(--fill);
	}
	.tname {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.caret {
		flex: none;
		color: var(--text-soft);
		font-size: 0.7em;
	}
	.pop {
		position: absolute;
		top: calc(100% + 4px);
		left: 0;
		z-index: 50;
		width: 16rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--surface);
		box-shadow: var(--shadow-2);
		overflow: hidden;
	}
	.search {
		width: 100%;
		padding: 0.4rem 0.6rem;
		border: none;
		border-bottom: 1px solid var(--border);
		background: var(--bg);
		color: var(--text);
		font-size: var(--fs-200);
	}
	.search:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: -2px;
	}
	.list {
		max-height: 18rem;
		overflow-y: auto;
		padding: 4px;
	}
	.ghead {
		padding: 0.4rem 0.55rem 0.15rem;
		color: var(--text-soft);
		font-family: var(--font-mono);
		font-size: var(--fs-100);
		text-transform: uppercase;
		letter-spacing: 0.06em;
	}
	.opt {
		display: flex;
		align-items: center;
		justify-content: space-between;
		width: 100%;
		padding: 0.35rem 0.55rem;
		border-radius: var(--radius-sm);
		text-align: left;
		color: var(--text);
		font-size: var(--fs-300);
		cursor: pointer;
	}
	.opt:hover,
	.opt.active {
		background: var(--fill);
	}
	.opt.sel {
		color: var(--accent);
	}
	.opt:focus-visible {
		outline: 2px solid var(--accent);
	}
	.tick {
		color: var(--accent);
		font-size: 0.85em;
	}
	.empty {
		padding: 0.6rem 0.55rem;
		color: var(--text-soft);
		font-size: var(--fs-200);
	}
</style>

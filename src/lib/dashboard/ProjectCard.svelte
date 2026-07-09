<script lang="ts">
	// CMP-07 project card (SCR-01). Title (Comfortaa), type glyph, folder + tags,
	// updated time (mono). The card is a button with an accessible name (opens the
	// project, INT-09); a separate ⋯ button and right-click open the context menu.
	// States: hover, selected, context-menu-open.
	import { PROJECT_TYPE_META } from '$lib/shared/project-types';
	import { formatRelative } from '$lib/shared/format-time';
	import type { ProjectRecord } from '$lib/shared/types';

	let {
		project,
		folderName = null,
		selected = false,
		menuOpen = false,
		onOpen,
		onMenu
	}: {
		project: ProjectRecord;
		folderName?: string | null;
		selected?: boolean;
		menuOpen?: boolean;
		onOpen: () => void;
		onMenu: (anchor: { x: number; y: number }) => void;
	} = $props();

	const meta = $derived(PROJECT_TYPE_META[project.type]);
	const updated = $derived(formatRelative(project.updatedAt));

	function openMenuFromButton(event: MouseEvent) {
		const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
		onMenu({ x: rect.right, y: rect.bottom });
	}

	function openMenuFromContext(event: MouseEvent) {
		event.preventDefault();
		onMenu({ x: event.clientX, y: event.clientY });
	}
</script>

<div
	class="wrap"
	class:selected
	class:menu-open={menuOpen}
	data-testid="project-card"
	data-name={project.name}
	data-type={project.type}
>
	<button
		type="button"
		class="card"
		aria-label={`Open ${project.name}`}
		onclick={onOpen}
		oncontextmenu={openMenuFromContext}
	>
		<span class="glyph" aria-hidden="true">{meta.glyph}</span>
		<span class="title">{project.name}</span>
		<span class="meta">
			{#if folderName}<span class="folder">{folderName}</span>{/if}
			{#each project.tags as tag (tag)}<span class="tag">#{tag}</span>{/each}
		</span>
		<span class="updated" data-testid="card-updated">{updated}</span>
	</button>
	<button
		type="button"
		class="menu-btn"
		aria-label={`Actions for ${project.name}`}
		aria-haspopup="menu"
		aria-expanded={menuOpen}
		data-testid="card-menu"
		onclick={openMenuFromButton}
	>
		⋯
	</button>
</div>

<style>
	.wrap {
		position: relative;
		border-radius: var(--radius-lg);
	}
	.card {
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
		width: 100%;
		height: 100%;
		min-height: 8.5rem;
		text-align: left;
		padding: 0.9rem 1rem;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		color: var(--text);
		cursor: pointer;
		transition:
			border-color 0.1s ease,
			box-shadow 0.1s ease;
	}
	.card:hover {
		border-color: var(--accent);
		box-shadow: var(--shadow-1);
	}
	.wrap.selected .card,
	.wrap.menu-open .card {
		border-color: var(--accent);
		box-shadow: 0 0 0 2px var(--accent-soft);
	}
	.glyph {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 2rem;
		height: 2rem;
		border-radius: var(--radius);
		background: var(--fill);
		font-family: var(--font-mono);
		font-size: var(--fs-200);
	}
	.title {
		font-family: var(--font-ui);
		font-weight: 700;
		font-size: var(--fs-400);
		line-height: var(--lh-tight);
		overflow-wrap: anywhere;
	}
	.meta {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem;
		margin-top: auto;
	}
	.folder {
		font-size: var(--fs-100);
		color: var(--text-soft);
	}
	.tag {
		font-family: var(--font-mono);
		font-size: var(--fs-100);
		color: var(--accent);
	}
	.updated {
		font-family: var(--font-mono);
		font-size: var(--fs-100);
		color: var(--text-soft);
	}
	.menu-btn {
		position: absolute;
		top: 0.4rem;
		right: 0.4rem;
		width: 1.6rem;
		height: 1.6rem;
		display: flex;
		align-items: center;
		justify-content: center;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--text-soft);
		border: 1px solid transparent;
		cursor: pointer;
		line-height: 1;
	}
	.menu-btn:hover,
	.menu-btn:focus-visible {
		background: var(--fill);
		color: var(--text);
	}
</style>

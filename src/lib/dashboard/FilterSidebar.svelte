<script lang="ts">
	// Dashboard side pane (SCR-01): folders + tag chips that AND-filter the grid
	// (FR-002 / INT-08 / CMP-11). Also creates folders (FR-005). Assignment of a
	// project to a folder/tags happens in the card's Organize dialog.
	import type { FolderId, FolderRecord } from '$lib/shared/types';

	let {
		folders,
		tags,
		activeFolderId,
		activeTags,
		onSelectFolder,
		onToggleTag,
		onNewFolder
	}: {
		folders: FolderRecord[];
		tags: string[];
		activeFolderId: FolderId | null;
		activeTags: string[];
		onSelectFolder: (id: FolderId | null) => void;
		onToggleTag: (tag: string) => void;
		onNewFolder: (name: string) => void;
	} = $props();

	let newFolder = $state('');

	function addFolder() {
		const name = newFolder.trim();
		if (name === '') return;
		onNewFolder(name);
		newFolder = '';
	}

	function folderKeydown(event: KeyboardEvent) {
		if (event.key === 'Enter') {
			event.preventDefault();
			addFolder();
		}
	}
</script>

<div class="p-3" data-testid="filter-sidebar">
	<h2 class="head">Folders</h2>
	<ul class="list">
		<li>
			<button
				type="button"
				class="row"
				class:active={activeFolderId === null}
				aria-pressed={activeFolderId === null}
				onclick={() => onSelectFolder(null)}
			>
				All projects
			</button>
		</li>
		{#each folders as folder (folder.id)}
			<li>
				<button
					type="button"
					class="row"
					class:active={activeFolderId === folder.id}
					aria-pressed={activeFolderId === folder.id}
					onclick={() => onSelectFolder(folder.id)}
				>
					{folder.name}
				</button>
			</li>
		{/each}
	</ul>
	<div class="mt-2 flex gap-1">
		<input
			class="field"
			type="text"
			placeholder="New folder"
			aria-label="New folder name"
			data-testid="new-folder-input"
			bind:value={newFolder}
			onkeydown={folderKeydown}
		/>
		<button type="button" class="add" aria-label="Create folder" onclick={addFolder}>+</button>
	</div>

	<h2 class="head mt-5">Tags</h2>
	{#if tags.length === 0}
		<p class="empty">No tags yet</p>
	{:else}
		<div class="chips">
			{#each tags as tag (tag)}
				<button
					type="button"
					class="chip"
					class:active={activeTags.includes(tag)}
					aria-pressed={activeTags.includes(tag)}
					onclick={() => onToggleTag(tag)}
				>
					#{tag}
				</button>
			{/each}
		</div>
	{/if}
</div>

<style>
	.head {
		font-size: var(--fs-200);
		font-weight: 700;
		color: var(--text-soft);
		text-transform: uppercase;
		letter-spacing: 0.03em;
	}
	.list {
		margin-top: 0.4rem;
		display: flex;
		flex-direction: column;
		gap: 0.1rem;
	}
	.row {
		display: block;
		width: 100%;
		text-align: left;
		padding: 0.35rem 0.5rem;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--text);
		font-size: var(--fs-300);
		cursor: pointer;
	}
	.row:hover {
		background: var(--surface);
	}
	.row.active {
		background: var(--accent-soft);
		color: var(--text);
		font-weight: 700;
	}
	.field {
		flex: 1;
		min-width: 0;
		padding: 0.3rem 0.45rem;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		color: var(--text);
		font-size: var(--fs-200);
	}
	.add {
		width: 1.9rem;
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		background: var(--surface);
		color: var(--text);
		cursor: pointer;
	}
	.chips {
		margin-top: 0.4rem;
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem;
	}
	.chip {
		padding: 0.2rem 0.5rem;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border);
		background: var(--surface);
		color: var(--text);
		font-family: var(--font-mono);
		font-size: var(--fs-100);
		cursor: pointer;
	}
	.chip.active {
		background: var(--accent-soft);
		border-color: var(--accent);
	}
	.empty {
		margin-top: 0.4rem;
		color: var(--text-soft);
		font-size: var(--fs-200);
	}
</style>

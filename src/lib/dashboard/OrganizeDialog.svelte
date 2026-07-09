<script lang="ts">
	// Assign a project to a folder and tags (FR-005). Persisted by the parent via
	// project-repo; changes immediately affect dashboard filtering (FR-002).
	// Folder creation lives in the sidebar; here you pick among existing folders.
	import { untrack } from 'svelte';
	import Modal from '$lib/shared/Modal.svelte';
	import type { FolderId, FolderRecord, ProjectRecord } from '$lib/shared/types';

	let {
		project,
		folders,
		onApply,
		onClose
	}: {
		project: ProjectRecord;
		folders: FolderRecord[];
		onApply: (change: { folderId: FolderId | null; tags: string[] }) => void;
		onClose: () => void;
	} = $props();

	// Seeded once from the project; applied back through the repository on Apply.
	let folderId = $state<FolderId | null>(untrack(() => project.folderId));
	let tags = $state<string[]>(untrack(() => [...project.tags]));
	let newTag = $state('');

	function addTag() {
		const value = newTag.trim().replace(/^#/, '');
		if (value !== '' && !tags.includes(value)) tags = [...tags, value];
		newTag = '';
	}

	function tagKeydown(event: KeyboardEvent) {
		if (event.key === 'Enter') {
			event.preventDefault();
			addTag();
		}
	}

	function removeTag(tag: string) {
		tags = tags.filter((t) => t !== tag);
	}
</script>

<Modal title="Organize project" {onClose} testid="organize-dialog">
	<h2 class="mb-3 font-bold" style="font-size: var(--fs-400);">Organize “{project.name}”</h2>

	<fieldset class="mb-4">
		<legend class="lbl">Folder</legend>
		<div class="folders">
			<label class="radio">
				<input
					type="radio"
					name="folder"
					value=""
					checked={folderId === null}
					onchange={() => (folderId = null)}
				/>
				<span>No folder</span>
			</label>
			{#each folders as folder (folder.id)}
				<label class="radio">
					<input
						type="radio"
						name="folder"
						value={folder.id}
						checked={folderId === folder.id}
						onchange={() => (folderId = folder.id)}
					/>
					<span>{folder.name}</span>
				</label>
			{/each}
		</div>
	</fieldset>

	<div class="mb-4">
		<span class="lbl">Tags</span>
		<div class="chips" data-testid="organize-tags">
			{#each tags as tag (tag)}
				<span class="chip">
					#{tag}
					<button type="button" aria-label={`Remove tag ${tag}`} onclick={() => removeTag(tag)}
						>×</button
					>
				</span>
			{/each}
			{#if tags.length === 0}<span class="empty">No tags yet</span>{/if}
		</div>
		<div class="mt-2 flex gap-2">
			<input
				class="field"
				type="text"
				placeholder="Add a tag"
				aria-label="Add a tag"
				data-testid="organize-tag-input"
				bind:value={newTag}
				onkeydown={tagKeydown}
			/>
			<button type="button" class="btn" onclick={addTag}>Add</button>
		</div>
	</div>

	<div class="flex justify-end gap-2">
		<button type="button" class="btn" onclick={onClose}>Cancel</button>
		<button
			type="button"
			class="btn primary"
			data-testid="organize-apply"
			onclick={() => onApply({ folderId, tags })}>Apply</button
		>
	</div>
</Modal>

<style>
	.lbl {
		display: block;
		margin-bottom: 0.4rem;
		font-size: var(--fs-200);
		color: var(--text-soft);
		font-weight: 700;
	}
	.folders {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		max-height: 9rem;
		overflow-y: auto;
	}
	.radio {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		font-size: var(--fs-300);
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem;
		min-height: 1.5rem;
	}
	.chip {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		padding: 0.1rem 0.2rem 0.1rem 0.4rem;
		border-radius: var(--radius-sm);
		background: var(--accent-soft);
		color: var(--text);
		font-family: var(--font-mono);
		font-size: var(--fs-100);
	}
	.chip button {
		border: none;
		background: transparent;
		color: var(--text-soft);
		cursor: pointer;
		font-size: var(--fs-200);
		line-height: 1;
	}
	.empty {
		color: var(--text-soft);
		font-size: var(--fs-200);
	}
	.field {
		flex: 1;
		padding: 0.4rem 0.6rem;
		background: var(--bg);
		border: 1px solid var(--border);
		border-radius: var(--radius);
		color: var(--text);
		font-family: var(--font-ui);
		font-size: var(--fs-300);
	}
	.btn {
		padding: 0.4rem 0.85rem;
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
</style>

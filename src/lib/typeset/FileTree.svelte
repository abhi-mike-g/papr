<script lang="ts">
	// SCR-05 file tree (CMP-02 family): the project's typeset-file documents,
	// flat for v1. Create/rename/delete flow through the mode's callbacks into
	// document-repo. Row look + inline rename follow the binder rows; roving
	// tabindex + arrows for keyboard operation (NFR-04).
	import type { DocumentRecord } from '$lib/shared/types';

	let {
		files,
		activeId,
		defaultExtension,
		onSelect,
		onCreate,
		onRename,
		onDelete
	}: {
		files: DocumentRecord[];
		activeId: string | null;
		/** Engine convention for new files (FR-054), e.g. `.typ`. */
		defaultExtension: string;
		onSelect(id: string): void;
		onCreate(name: string): void;
		onRename(id: string, name: string): void;
		onDelete(id: string): void;
	} = $props();

	let renamingId = $state<string | null>(null);
	let creating = $state(false);

	function focusAndSelectStem(el: HTMLInputElement) {
		el.focus();
		const dot = el.value.lastIndexOf('.');
		el.setSelectionRange(0, dot > 0 ? dot : el.value.length);
	}

	// Commit guards: Enter commits and unmounts the input, and Chromium then
	// fires blur on the removed element — without the guard each commit runs
	// twice (create duplicated the file).
	function commitRename(id: string, value: string) {
		if (renamingId !== id) return;
		renamingId = null;
		const name = value.trim();
		if (name) onRename(id, name);
	}

	function commitCreate(value: string) {
		if (!creating) return;
		creating = false;
		const name = value.trim();
		if (name) onCreate(name.includes('.') ? name : `${name}${defaultExtension}`);
	}

	function onRowKeydown(event: KeyboardEvent, index: number, id: string) {
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			const next = index + (event.key === 'ArrowDown' ? 1 : -1);
			const rows = (event.currentTarget as HTMLElement)
				.closest('[data-testid="file-tree"]')
				?.querySelectorAll<HTMLElement>('[data-testid="file-row"]');
			rows?.[next]?.focus();
		} else if (event.key === 'Enter') {
			onSelect(id);
		} else if (event.key === 'F2') {
			event.preventDefault();
			renamingId = id;
		}
	}
</script>

<nav class="tree" aria-label="Project files" data-testid="file-tree">
	<div class="head">
		<h2 class="title">Files</h2>
		<button
			type="button"
			class="add"
			title="New file"
			aria-label="New file"
			data-testid="file-add"
			onclick={() => (creating = true)}
		>
			＋
		</button>
	</div>

	<ul class="rows" role="listbox" aria-label="Files">
		{#each files as file, index (file.id)}
			<li>
				{#if renamingId === file.id}
					<input
						class="rename"
						value={file.title}
						aria-label="Rename file"
						data-testid="file-rename-input"
						use:focusAndSelectStem
						onkeydown={(e) => {
							e.stopPropagation();
							if (e.key === 'Enter') commitRename(file.id, e.currentTarget.value);
							else if (e.key === 'Escape') renamingId = null;
						}}
						onblur={(e) => commitRename(file.id, e.currentTarget.value)}
					/>
				{:else}
					<div
						class="row"
						class:active={file.id === activeId}
						role="option"
						aria-selected={file.id === activeId}
						tabindex={file.id === activeId || (activeId === null && index === 0) ? 0 : -1}
						data-testid="file-row"
						data-title={file.title}
						onclick={() => onSelect(file.id)}
						onkeydown={(e) => onRowKeydown(e, index, file.id)}
					>
						<span class="name" data-testid="file-title">{file.title}</span>
						<span class="ops">
							<button
								type="button"
								class="op"
								title="Rename"
								aria-label={`Rename ${file.title}`}
								data-testid="file-rename"
								onclick={(e) => {
									e.stopPropagation();
									renamingId = file.id;
								}}
							>
								✎
							</button>
							<button
								type="button"
								class="op"
								title="Delete"
								aria-label={`Delete ${file.title}`}
								data-testid="file-delete"
								onclick={(e) => {
									e.stopPropagation();
									onDelete(file.id);
								}}
							>
								✕
							</button>
						</span>
					</div>
				{/if}
			</li>
		{/each}
		{#if creating}
			<li>
				<input
					class="rename"
					value=""
					placeholder={`name${defaultExtension}`}
					aria-label="New file name"
					data-testid="file-create-input"
					use:focusAndSelectStem
					onkeydown={(e) => {
						e.stopPropagation();
						if (e.key === 'Enter') commitCreate(e.currentTarget.value);
						else if (e.key === 'Escape') creating = false;
					}}
					onblur={(e) => commitCreate(e.currentTarget.value)}
				/>
			</li>
		{/if}
	</ul>
	{#if files.length === 0 && !creating}
		<p class="empty">No files yet.</p>
	{/if}
</nav>

<style>
	.tree {
		display: flex;
		flex-direction: column;
		min-height: 0;
		padding: 0.5rem 0.4rem 2rem;
	}
	.head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0 0.35rem 0.35rem;
	}
	.title {
		color: var(--text-soft);
		font-size: var(--fs-100);
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.06em;
	}
	.add {
		width: 1.5rem;
		height: 1.5rem;
		border-radius: var(--radius-sm);
		color: var(--text-soft);
		cursor: pointer;
	}
	.add:hover {
		background: var(--accent-soft);
		color: var(--text);
	}
	.rows {
		overflow: auto;
	}
	.row {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		padding: 0.25rem 0.45rem;
		border-radius: var(--radius-sm);
		cursor: pointer;
	}
	.row:hover {
		background: var(--surface);
	}
	.row.active {
		background: var(--accent-soft);
	}
	.row:focus-visible {
		outline: 2px solid var(--accent-soft);
		outline-offset: -2px;
	}
	.name {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-family: var(--font-mono);
		font-size: var(--fs-200);
		color: var(--text);
	}
	.ops {
		display: none;
		gap: 0.15rem;
	}
	.row:hover .ops,
	.row:focus-within .ops {
		display: inline-flex;
	}
	.op {
		width: 1.3rem;
		height: 1.3rem;
		border-radius: var(--radius-sm);
		color: var(--text-soft);
		font-size: var(--fs-100);
		cursor: pointer;
	}
	.op:hover {
		background: var(--fill);
		color: var(--text);
	}
	.rename {
		width: 100%;
		padding: 0.2rem 0.4rem;
		border: 1px solid var(--accent);
		border-radius: var(--radius-sm);
		background: var(--surface);
		color: var(--text);
		font-family: var(--font-mono);
		font-size: var(--fs-200);
	}
	.empty {
		padding: 0.5rem 0.45rem;
		color: var(--text-soft);
		font-size: var(--fs-200);
	}
</style>

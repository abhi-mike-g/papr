<script lang="ts">
	// SCR-01 Dashboard (FR-002/003/004/005). Side folders+tags · project grid ·
	// top search · +New chooser. All data flows through repositories (FR-110);
	// clicking a card routes to its mode (DR-010 dispatch lives in /project/[id]).
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import Toolbar from '$lib/workspace/Toolbar.svelte';
	import StatusBar from '$lib/workspace/StatusBar.svelte';
	import FilterSidebar from './FilterSidebar.svelte';
	import ProjectCard from './ProjectCard.svelte';
	import NewChooser from './NewChooser.svelte';
	import CardContextMenu, { type MenuAction } from './CardContextMenu.svelte';
	import RenameDialog from './RenameDialog.svelte';
	import ConfirmDialog from '$lib/shared/ConfirmDialog.svelte';
	import OrganizeDialog from './OrganizeDialog.svelte';
	import { filterProjects, pruneActiveTags } from './filter';
	import {
		createProject,
		deleteProject,
		duplicateProject,
		listProjects,
		updateProject
	} from '$lib/persistence/project-repo';
	import { createFolder, listFolders } from '$lib/persistence/folder-repo';
	import { createDocument } from '$lib/persistence/document-repo';
	import { DEFAULT_PROJECT_NAME } from '$lib/shared/project-types';
	import type { FolderId, FolderRecord, ProjectRecord, ProjectType } from '$lib/shared/types';

	let projects = $state<ProjectRecord[]>([]);
	let folders = $state<FolderRecord[]>([]);
	let loading = $state(true);

	let activeFolderId = $state<FolderId | null>(null);
	let activeTags = $state<string[]>([]);
	let query = $state('');

	let chooserOpen = $state(false);
	let creating = $state(false);
	let importing = $state(false);
	let menu = $state<{ project: ProjectRecord; x: number; y: number } | null>(null);
	let dialog = $state<{ kind: 'rename' | 'organize' | 'delete'; project: ProjectRecord } | null>(
		null
	);

	const filtered = $derived(
		filterProjects(projects, { folderId: activeFolderId, tags: activeTags, query })
	);
	const allTags = $derived([...new Set(projects.flatMap((p) => p.tags))].sort());
	const folderName = $derived(
		(id: FolderId | null) => folders.find((f) => f.id === id)?.name ?? null
	);

	async function reload() {
		[projects, folders] = await Promise.all([listProjects(), listFolders()]);
		activeTags = pruneActiveTags(activeTags, projects);
		loading = false;
	}

	onMount(reload);

	async function createAndOpen(type: ProjectType) {
		if (creating) return;
		creating = true;
		try {
			const project = await createProject({ name: DEFAULT_PROJECT_NAME[type], type });
			// A note opens straight into its single root document (FR-001).
			if (type === 'note') {
				await createDocument({ projectId: project.id, title: project.name, type: 'note' });
			}
			await goto(resolve('/project/[id]', { id: project.id }));
		} finally {
			creating = false;
			chooserOpen = false;
		}
	}

	function openProject(project: ProjectRecord) {
		void goto(resolve('/project/[id]', { id: project.id }));
	}

	/** FR-112: restore a `.zip` backup as a NEW project, then open it. */
	async function importBackup() {
		if (importing) return;
		importing = true;
		try {
			const { openFileFromDisk } = await import('$lib/persistence/fsa');
			const file = await openFileFromDisk([
				{ description: 'papr backup', accept: { 'application/zip': ['.zip'] } }
			]);
			if (!file) return;
			const { importProjectZip } = await import('$lib/persistence/export');
			const id = await importProjectZip(file);
			await goto(resolve('/project/[id]', { id }));
		} finally {
			importing = false;
		}
	}

	async function newFolder(name: string) {
		await createFolder(name);
		folders = await listFolders();
	}

	function toggleTag(tag: string) {
		activeTags = activeTags.includes(tag)
			? activeTags.filter((t) => t !== tag)
			: [...activeTags, tag];
	}

	function onMenuSelect(action: MenuAction) {
		const project = menu?.project;
		menu = null;
		if (!project) return;
		if (action === 'duplicate') void duplicate(project);
		else dialog = { kind: action, project };
	}

	async function duplicate(project: ProjectRecord) {
		await duplicateProject(project.id);
		await reload();
	}

	async function applyRename(name: string) {
		if (dialog) await updateProject(dialog.project.id, { name });
		dialog = null;
		await reload();
	}

	async function applyDelete() {
		if (dialog) await deleteProject(dialog.project.id);
		dialog = null;
		await reload();
	}

	async function applyOrganize(change: { folderId: FolderId | null; tags: string[] }) {
		if (dialog) await updateProject(dialog.project.id, change);
		dialog = null;
		await reload();
	}
</script>

<div class="flex h-full flex-col">
	<Toolbar title="dashboard">
		{#snippet right()}
			<input
				class="search"
				type="search"
				placeholder="Search projects…"
				aria-label="Search projects by title"
				data-testid="dashboard-search"
				bind:value={query}
			/>
			<button
				type="button"
				class="new-btn"
				data-testid="import-project"
				disabled={importing}
				onclick={() => void importBackup()}
			>
				{importing ? 'Importing…' : '⤒ Import'}
			</button>
			<button
				type="button"
				class="new-btn"
				data-testid="new-project"
				onclick={() => (chooserOpen = true)}
			>
				+ New
			</button>
			<a
				class="new-btn gear"
				href={resolve('/settings')}
				data-testid="dashboard-settings"
				aria-label="Settings"
				title="Settings"
			>
				⚙
			</a>
		{/snippet}
	</Toolbar>

	<div class="flex min-h-0 grow">
		<aside
			class="w-56 shrink-0 overflow-auto border-r"
			style="background: var(--fill); border-color: var(--border);"
			aria-label="Filters"
			data-testid="side-pane"
		>
			<FilterSidebar
				{folders}
				tags={allTags}
				{activeFolderId}
				{activeTags}
				onSelectFolder={(id) => (activeFolderId = id)}
				onToggleTag={toggleTag}
				onNewFolder={newFolder}
			/>
		</aside>

		<main
			class="min-w-0 grow overflow-auto p-5"
			style="background: var(--bg);"
			data-testid="main-pane"
		>
			{#if loading}
				<p style="color: var(--text-soft);">Loading projects…</p>
			{:else if projects.length === 0}
				<div class="empty" data-testid="dashboard-empty">
					<h1 class="mb-2 font-bold" style="font-size: var(--fs-600);">papr</h1>
					<p class="mb-1" style="color: var(--text-soft);">
						No projects yet. Create your first — a note, a book, a typeset document, or a diagram.
					</p>
					<p class="mb-5" style="color: var(--text-soft); font-size: var(--fs-200);">
						Your words never leave this machine.
					</p>
					<button type="button" class="new-btn big" onclick={() => (chooserOpen = true)}>
						+ New project
					</button>
				</div>
			{:else if filtered.length === 0}
				<div class="empty" data-testid="dashboard-no-results">
					<p style="color: var(--text-soft);">No projects match these filters.</p>
				</div>
			{:else}
				<div class="grid" data-testid="project-grid">
					{#each filtered as project (project.id)}
						<ProjectCard
							{project}
							folderName={folderName(project.folderId)}
							menuOpen={menu?.project.id === project.id}
							onOpen={() => openProject(project)}
							onMenu={(anchor) => (menu = { project, x: anchor.x, y: anchor.y })}
						/>
					{/each}
				</div>
			{/if}
		</main>
	</div>

	<StatusBar mode="dashboard" />
</div>

{#if chooserOpen}
	<NewChooser busy={creating} onChoose={createAndOpen} onClose={() => (chooserOpen = false)} />
{/if}

{#if menu}
	<CardContextMenu x={menu.x} y={menu.y} onSelect={onMenuSelect} onClose={() => (menu = null)} />
{/if}

{#if dialog?.kind === 'rename'}
	<RenameDialog
		initialName={dialog.project.name}
		onSave={applyRename}
		onClose={() => (dialog = null)}
	/>
{:else if dialog?.kind === 'delete'}
	<ConfirmDialog
		title="Delete project"
		message={`Delete “${dialog.project.name}”? This removes the project and its documents and can't be undone.`}
		confirmLabel="Delete"
		danger
		onConfirm={applyDelete}
		onClose={() => (dialog = null)}
	/>
{:else if dialog?.kind === 'organize'}
	<OrganizeDialog
		project={dialog.project}
		{folders}
		onApply={applyOrganize}
		onClose={() => (dialog = null)}
	/>
{/if}

<style>
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
		gap: 1rem;
	}
	.empty {
		max-width: 30rem;
		margin: 3rem auto;
		text-align: center;
	}
	.search {
		width: min(18rem, 40vw);
		padding: 0.35rem 0.6rem;
		background: var(--bg);
		border: 1px solid var(--border);
		border-radius: var(--radius);
		color: var(--text);
		font-size: var(--fs-200);
	}
	.new-btn {
		padding: 0.35rem 0.8rem;
		background: var(--accent);
		border: 1px solid var(--accent);
		border-radius: var(--radius);
		color: var(--surface);
		font-size: var(--fs-200);
		font-weight: 700;
		cursor: pointer;
	}
	.new-btn.big {
		padding: 0.6rem 1.2rem;
		font-size: var(--fs-300);
	}
	/* The gear is a secondary action — not accent-filled like +New. */
	.new-btn.gear {
		display: inline-flex;
		align-items: center;
		background: var(--fill);
		border-color: var(--border);
		color: var(--text-soft);
		text-decoration: none;
	}
	.new-btn.gear:hover {
		color: var(--text);
	}
</style>

<script lang="ts">
	// Workspace route: /project/[id] dispatches the main-pane mode by project
	// type (DR-010, FR-003). note → SCR-03, book → SCR-04, diagram → SCR-06,
	// typst/latex → SCR-05 (one typeset mode, two engines — DR-005).
	import { page } from '$app/state';
	import { getProject } from '$lib/persistence/project-repo';
	import { collectDiagramOrphans } from '$lib/persistence/diagram-gc';
	import WorkspaceShell from '$lib/workspace/WorkspaceShell.svelte';
	import NoteMode from '$lib/editor/NoteMode.svelte';
	import BookMode from '$lib/editor/BookMode.svelte';
	import DiagramMode from '$lib/diagram/DiagramMode.svelte';
	import TypesetMode from '$lib/typeset/TypesetMode.svelte';
	import type { ProjectId } from '$lib/shared/types';

	const projectId = $derived(page.params.id as ProjectId);
	// One read feeds both the mode dispatch below and the tab title.
	const projectLoad = $derived(getProject(projectId));

	// The tab names the open project. Reset first, then fill in when the read
	// lands — guarded so a slow read cannot rename the tab after a switch.
	let title = $state('papr');
	$effect(() => {
		const load = projectLoad;
		let stale = false;
		title = 'papr';
		void load.then((project) => {
			if (!stale && project) title = `${project.name} — papr`;
		});
		return () => {
			stale = true;
		};
	});

	// Opportunistic diagram-orphan GC on project open (FR-044 debt); a global,
	// undo-safe sweep — cheap at this cadence, writes no tracked state.
	$effect(() => {
		void projectId; // re-run once per project opened
		void collectDiagramOrphans();
	});
</script>

<svelte:head>
	<title>{title}</title>
</svelte:head>

{#await projectLoad}
	<WorkspaceShell title="loading…">
		{#snippet main()}
			<div class="p-6" style="color: var(--text-soft);">Loading project…</div>
		{/snippet}
	</WorkspaceShell>
{:then project}
	{#if !project}
		<WorkspaceShell title="unknown project" mode={null}>
			{#snippet side()}
				<div class="p-3" style="color: var(--text-soft); font-size: var(--fs-200);">—</div>
			{/snippet}
			{#snippet main()}
				<div class="flex h-full items-center justify-center p-6">
					<div
						class="rounded-[var(--radius-lg)] border p-6 text-center"
						style="background: var(--surface); border-color: var(--border);"
						data-testid="project-not-found"
					>
						<p class="mb-1 font-bold">Project not found</p>
						<p style="color: var(--text-soft);">
							No project with this id exists locally. Projects are created from the dashboard.
						</p>
					</div>
				</div>
			{/snippet}
			{#snippet inspector()}
				<div class="p-3" style="color: var(--text-soft); font-size: var(--fs-200);">
					Nothing selected
				</div>
			{/snippet}
		</WorkspaceShell>
	{:else if project.type === 'note'}
		{#key project.id}
			<NoteMode {project} />
		{/key}
	{:else if project.type === 'book'}
		{#key project.id}
			<BookMode {project} />
		{/key}
	{:else if project.type === 'diagram'}
		{#key project.id}
			<DiagramMode {project} />
		{/key}
	{:else}
		{#key project.id}
			<TypesetMode {project} />
		{/key}
	{/if}
{/await}

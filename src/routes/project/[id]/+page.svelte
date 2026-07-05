<script lang="ts">
	// Workspace route: /project/[id] dispatches the main-pane mode by project
	// type (DR-010). Phase 1 ships the shell only — each mode is a stub that
	// names what will land there and in which phase.
	import { page } from '$app/state';
	import { getProject } from '$lib/persistence/project-repo';
	import WorkspaceShell from '$lib/workspace/WorkspaceShell.svelte';
	import type { ProjectId, ProjectType } from '$lib/shared/types';

	const projectId = $derived(page.params.id as ProjectId);

	const modeStubs: Record<ProjectType, string> = {
		note: 'Rich-text editor (SCR-03) — Phase 3',
		book: 'Editor + binder + corkboard + snapshots (SCR-04) — Phase 3',
		typst: 'Typeset IDE, Typst engine (SCR-05) — Phase 6',
		latex: 'Typeset IDE, LaTeX engine (SCR-05) — Phase 6',
		diagram: 'Excalidraw canvas (SCR-06) — Phase 5'
	};
</script>

{#await getProject(projectId)}
	<WorkspaceShell title="loading…">
		{#snippet main()}
			<div class="p-6" style="color: var(--text-soft);">Loading project…</div>
		{/snippet}
	</WorkspaceShell>
{:then project}
	<WorkspaceShell
		title={project ? project.name : 'unknown project'}
		mode={project ? project.type : null}
	>
		{#snippet side()}
			<div class="p-3" style="color: var(--text-soft); font-size: var(--fs-200);">
				{project?.type === 'book' || project?.type === 'typst' || project?.type === 'latex'
					? 'Binder / file tree (Phase 3/6)'
					: 'Outline (Phase 3)'}
			</div>
		{/snippet}
		{#snippet main()}
			<div class="flex h-full items-center justify-center p-6">
				{#if project}
					<div
						class="rounded-[var(--radius-lg)] border p-6 text-center"
						style="background: var(--surface); border-color: var(--border);"
					>
						<p class="mb-1 font-bold">{project.name}</p>
						<p style="color: var(--text-soft);">{modeStubs[project.type]}</p>
					</div>
				{:else}
					<div
						class="rounded-[var(--radius-lg)] border p-6 text-center"
						style="background: var(--surface); border-color: var(--border);"
						data-testid="project-not-found"
					>
						<p class="mb-1 font-bold">Project not found</p>
						<p style="color: var(--text-soft);">
							No project with this id exists locally. Projects are created from the dashboard (Phase
							2).
						</p>
					</div>
				{/if}
			</div>
		{/snippet}
		{#snippet inspector()}
			<div class="p-3" style="color: var(--text-soft); font-size: var(--fs-200);">
				Nothing selected
			</div>
		{/snippet}
	</WorkspaceShell>
{/await}

<script lang="ts">
	// Workspace route: /project/[id] dispatches the main-pane mode by project
	// type (DR-010, FR-003). note → SCR-03, book → SCR-04, diagram → SCR-06;
	// typst and latex render labeled mode stubs until Phase 6.
	import { page } from '$app/state';
	import { getProject } from '$lib/persistence/project-repo';
	import WorkspaceShell from '$lib/workspace/WorkspaceShell.svelte';
	import NoteMode from '$lib/editor/NoteMode.svelte';
	import BookMode from '$lib/editor/BookMode.svelte';
	import DiagramMode from '$lib/diagram/DiagramMode.svelte';
	import type { ProjectId, ProjectType } from '$lib/shared/types';

	const projectId = $derived(page.params.id as ProjectId);

	// note, book & diagram own their workspace; the typeset pair render stubs.
	const modeStubs: Record<ProjectType, string> = {
		note: '',
		book: '',
		diagram: '',
		typst: 'Typeset IDE, Typst engine (SCR-05) — Phase 6',
		latex: 'Typeset IDE, LaTeX engine (SCR-05) — Phase 6'
	};
</script>

{#await getProject(projectId)}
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
		<WorkspaceShell title={project.name} mode={project.type}>
			{#snippet side()}
				<div class="p-3" style="color: var(--text-soft); font-size: var(--fs-200);">
					File tree (Phase 6)
				</div>
			{/snippet}
			{#snippet main()}
				<div class="flex h-full items-center justify-center p-6">
					<div
						class="rounded-[var(--radius-lg)] border p-6 text-center"
						style="background: var(--surface); border-color: var(--border);"
						data-testid="mode-stub"
					>
						<p class="mb-1 font-bold">{project.name}</p>
						<p style="color: var(--text-soft);">{modeStubs[project.type]}</p>
					</div>
				</div>
			{/snippet}
			{#snippet inspector()}
				<div class="p-3" style="color: var(--text-soft); font-size: var(--fs-200);">
					Nothing selected
				</div>
			{/snippet}
		</WorkspaceShell>
	{/if}
{/await}

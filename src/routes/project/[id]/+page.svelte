<script lang="ts">
	// Workspace route: /project/[id] dispatches the main-pane mode by project type
	// (DR-010, FR-003). Phase 2 wires the editor shell for note & book; typst,
	// latex and diagram render labeled mode stubs until their phases (6/5).
	import { page } from '$app/state';
	import { getProject } from '$lib/persistence/project-repo';
	import WorkspaceShell from '$lib/workspace/WorkspaceShell.svelte';
	import EditorMode from '$lib/editor/EditorMode.svelte';
	import type { ProjectId, ProjectType } from '$lib/shared/types';

	const projectId = $derived(page.params.id as ProjectId);

	// Live status-bar metrics fed up from the editor (FR-033).
	let stats = $state<{ wordCount: number | null; cursor: string | null }>({
		wordCount: null,
		cursor: null
	});
	function onStats(next: { wordCount: number; cursor: string }) {
		stats = next;
	}

	// note & book use the editor shell; these three render labeled stubs.
	const modeStubs: Record<ProjectType, string> = {
		note: '',
		book: '',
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
	{:else if project.type === 'note' || project.type === 'book'}
		<WorkspaceShell
			title={project.name}
			mode={project.type}
			wordCount={stats.wordCount}
			cursor={stats.cursor}
		>
			{#snippet side()}
				<div class="p-3" style="color: var(--text-soft); font-size: var(--fs-200);">
					{project.type === 'book' ? 'Binder (Phase 3)' : 'Outline (Phase 3)'}
				</div>
			{/snippet}
			{#snippet main()}
				{#key project.id}
					<EditorMode {project} {onStats} />
				{/key}
			{/snippet}
			{#snippet inspector()}
				<div class="p-3" style="color: var(--text-soft); font-size: var(--fs-200);">
					Nothing selected
				</div>
			{/snippet}
		</WorkspaceShell>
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

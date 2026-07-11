<script lang="ts">
	// SCR-06 standalone diagram (FR-040/041): the full canvas IS the main pane
	// — no binder, no papr inspector. The "shape inspector" is Excalidraw's own
	// properties island (CMP-14, DR-004): it appears on shape-select and on
	// tool-select, and Esc returns to the plain canvas — upstream behaviour,
	// deliberately untouched. Scene persistence: ownerRef = project id
	// (FR-045) via the canvas' debounced save + flush lifecycle.
	import ExcalidrawCanvas from './ExcalidrawCanvas.svelte';
	import WorkspaceShell from '$lib/workspace/WorkspaceShell.svelte';
	import type { ProjectRecord } from '$lib/shared/types';

	let { project }: { project: ProjectRecord } = $props();
</script>

<WorkspaceShell title={project.name} mode="diagram" persistId={project.id}>
	{#snippet main()}
		<div class="h-full min-h-0">
			<ExcalidrawCanvas ownerRef={project.id} label={`${project.name} canvas`} />
		</div>
	{/snippet}
</WorkspaceShell>

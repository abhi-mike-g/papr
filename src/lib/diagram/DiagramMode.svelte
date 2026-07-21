<script lang="ts">
	// SCR-06 standalone diagram (FR-040/041): the full canvas IS the main pane
	// — no binder, no papr inspector. The "shape inspector" is Excalidraw's own
	// properties island (CMP-14, DR-004): it appears on shape-select and on
	// tool-select, and Esc returns to the plain canvas — upstream behaviour,
	// deliberately untouched. Scene persistence: ownerRef = project id
	// (FR-045) via the canvas' debounced save + flush lifecycle.
	import ExcalidrawCanvas from './ExcalidrawCanvas.svelte';
	import { exportSceneAs } from './export-scene';
	import ExportMenu from '$lib/editor/export/ExportMenu.svelte';
	import { runProjectBackup } from '$lib/editor/export/actions';
	import WorkspaceShell from '$lib/workspace/WorkspaceShell.svelte';
	import type { ProjectRecord } from '$lib/shared/types';

	let { project }: { project: ProjectRecord } = $props();
	let canvasRef = $state<ExcalidrawCanvas | null>(null);

	async function pick(format: string) {
		// The canvas debounces its scene saves — flush so the export is current.
		await canvasRef?.flush();
		if (format === 'zip') await runProjectBackup(project);
		else await exportSceneAs(project, format as 'svg' | 'png');
	}
</script>

<WorkspaceShell title={project.name} mode="diagram" persistId={project.id}>
	{#snippet toolbarRight()}
		<ExportMenu
			items={[
				{ id: 'svg', label: 'Scene as SVG (.svg)' },
				{ id: 'png', label: 'Scene as PNG (.png)' },
				{ id: 'zip', label: 'Project backup (.zip)' }
			]}
			onPick={pick}
		/>
	{/snippet}
	{#snippet main()}
		<div class="h-full min-h-0">
			<ExcalidrawCanvas
				bind:this={canvasRef}
				ownerRef={project.id}
				label={`${project.name} canvas`}
			/>
		</div>
	{/snippet}
</WorkspaceShell>

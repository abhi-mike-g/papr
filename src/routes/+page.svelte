<script lang="ts">
	// Dashboard placeholder (SCR-01 lands in Phase 2 — FR-001…005). For now:
	// a real empty state (no gray bars), the toolbar with the theme toggle,
	// and the status bar with the durability indicator.
	import StatusBar from '$lib/workspace/StatusBar.svelte';
	import Toolbar from '$lib/workspace/Toolbar.svelte';
</script>

<div class="flex h-full flex-col">
	<Toolbar title="dashboard" />
	<main class="flex min-h-0 grow items-center justify-center" style="background: var(--bg);">
		<div
			class="max-w-md rounded-[var(--radius-lg)] border p-8 text-center"
			style="background: var(--surface); border-color: var(--border); box-shadow: var(--shadow-1);"
		>
			<h1 class="mb-2 font-bold" style="font-size: var(--fs-600);">papr</h1>
			<p style="color: var(--text-soft);">
				No projects yet. The dashboard — projects, folders, tags, search and the +New chooser —
				arrives in Phase 2.
			</p>
			<p class="mt-4" style="color: var(--text-soft); font-size: var(--fs-200);">
				Your words never leave this machine.
			</p>
		</div>
	</main>
	<StatusBar mode="dashboard" />
</div>

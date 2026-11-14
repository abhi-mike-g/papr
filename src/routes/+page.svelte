<script lang="ts">
	// Dashboard route (/) — SCR-01. The screen lives in the dashboard module.
	import Dashboard from '$lib/dashboard/Dashboard.svelte';
</script>

<!-- Each route sets its own title: Svelte never restores a previous page's
     <title> on navigation, so without this the tab would keep saying
     "Settings — papr" after coming back from Settings. -->
<svelte:head>
	<title>papr</title>
</svelte:head>

<Dashboard />

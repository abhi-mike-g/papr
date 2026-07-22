<script lang="ts">
	// Settings route (SCR-09). Client-only like the rest of the app; the shell
	// owns the layout, search, and live preview.
	import SettingsScreen from '$lib/settings/SettingsScreen.svelte';
</script>

<svelte:head>
	<title>Settings — papr</title>
</svelte:head>

<SettingsScreen />

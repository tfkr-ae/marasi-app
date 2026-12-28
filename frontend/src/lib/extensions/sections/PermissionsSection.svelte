<script>
	import PermissionList from "../PermissionList.svelte";
	import Section from "./Section.svelte";

	export let ext;
</script>

<Section title="Permissions">
	{#if ext.status === "error" && !ext.permissions.length}
		<!-- A package Marasi can't read lists none, whatever it asks for. -->
		<p class="text-dim-60">Unknown</p>
	{:else}
		<PermissionList permissions={ext.permissions} />
	{/if}
</Section>

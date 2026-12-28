<script>
	import PermissionList from "../PermissionList.svelte";
	import Section from "./Section.svelte";

	export let ext;
</script>

<Section title="Permissions">
	<PermissionList permissions={ext.permissions} />
</Section>

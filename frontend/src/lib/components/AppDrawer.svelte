<script>
	import { Drawer, getDrawerStore } from "@skeletonlabs/skeleton";
	const drawerStore = getDrawerStore();
	import ServiceLog from "./ServiceLog.svelte";
	import { SERVICE_LOG_DRAWER } from "../serviceLog.js";
</script>

<Drawer
	position={$drawerStore.position || "bottom"}
	rounded={$drawerStore.rounded || "0"}
	height={$drawerStore.height || "h-3/5"}
	width={$drawerStore.width || "w-full"}
>
	{#if $drawerStore.id === SERVICE_LOG_DRAWER.id}
		<ServiceLog />
	{/if}
</Drawer>

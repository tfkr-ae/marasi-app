<script>
	import { tick } from "svelte";
	import { Drawer, getDrawerStore, getToastStore } from "@skeletonlabs/skeleton";
	import { mobile } from "../platform.js";
	import { toastError } from "../toasts.js";
	const drawerStore = getDrawerStore();
	const toastStore = getToastStore();
	import ServiceLog from "./ServiceLog.svelte";
	import { SERVICE_LOG_DRAWER } from "../serviceLog.js";

	const FOCUSABLE =
		'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

	async function focusDrawerContent() {
		await tick();
		if ($mobile) return;
		const backdrop = document.querySelector(".drawer-backdrop");
		if (!backdrop) return;
		const active = document.activeElement;
		if (active && backdrop.contains(active) && active !== backdrop) return;
		backdrop.querySelector(FOCUSABLE)?.focus?.({ preventScroll: true });
	}

	// Lazy-load extension drawer & logs components so AppDrawer doesn't pull
	// ExtensionUI (and CodeMirror) into the root startup bundle.
	let ExtensionLogs = null;
	let loadingLogs = false;
	let ExtensionDrawerWrapper = null;
	let loadingDrawer = false;
	$: if ($drawerStore.id === "extension-logs" && !ExtensionLogs && !loadingLogs) {
		loadingLogs = true;
		import("./ExtensionLogs.svelte")
			.then((m) => {
				ExtensionLogs = m.default;
				focusDrawerContent();
			})
			.catch((err) => {
				console.error("Failed to load extension logs:", err);
				toastError(toastStore, "Could not open extension logs");
				drawerStore.close();
			})
			.finally(() => (loadingLogs = false));
	}
	$: if ($drawerStore.id === "extension-drawer" && !ExtensionDrawerWrapper && !loadingDrawer) {
		loadingDrawer = true;
		import("../extensions/components/ExtensionDrawerWrapper.svelte")
			.then((m) => {
				ExtensionDrawerWrapper = m.default;
				focusDrawerContent();
			})
			.catch((err) => {
				console.error("Failed to load extension drawer:", err);
				toastError(toastStore, "Could not open extension panel");
				drawerStore.close();
			})
			.finally(() => (loadingDrawer = false));
	}

	$: drawerPosition = $drawerStore?.position || "bottom";
	$: drawerHeight = $drawerStore?.height || "h-3/5";
	$: drawerWidth = $drawerStore?.width || "w-full";
	$: drawerRounded = $drawerStore?.rounded || "0";
</script>

<Drawer
	position={drawerPosition}
	rounded={drawerRounded}
	height={drawerHeight}
	width={drawerWidth}
	bgDrawer="bg-surface-100-800-token"
>
	{#if $drawerStore.id === "extension-logs" && ExtensionLogs}
		<svelte:component this={ExtensionLogs} extensionName={$drawerStore.meta.extensionName} />
	{/if}
	{#if $drawerStore.id === SERVICE_LOG_DRAWER.id}
		<ServiceLog />
	{/if}
	{#if $drawerStore.id === "extension-drawer" && ExtensionDrawerWrapper}
		<svelte:component this={ExtensionDrawerWrapper} />
	{/if}
</Drawer>

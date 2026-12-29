<script>
	// Workbench right-hand split pane for Workshop → Rigs:
	// `Preview | Routes | Console` tabs.
	// - Preview: Live Preview re-hosting the rig's single running InterfacePage / native web view
	// - Routes: Workshop Route Tester sharing `extensionRoutes` with Rigging's Routes tab
	// - Console: Unified Console merging `rig.log`, live `rig.event`, and `interfaceLogs`
	import { phoneWidth } from "../platform.js";
	import { interfaceLogs } from "../../stores/interfaceLogsStore.js";
	import { rigEvents } from "../../stores/rigEventsStore.js";
	import RigConsolePane from "./RigConsolePane.svelte";
	import RigLivePreview from "./RigLivePreview.svelte";
	import RigRouteTester from "./RigRouteTester.svelte";

	export let rig = null;
	export let sessionFiles = null;
	export let tab = "preview"; // "preview" | "routes" | "console"
	/** True while the Live Preview pane is on screen (desktop Preview tab or phone Preview tab). */
	export let previewVisible = false;
	/** True while a modal, drawer, or mobile slide-over dock covers the preview slot. */
	export let occluded = false;
	export let onSelectTab = () => {};
	export let onApprove = () => {};
	export let onEnable = () => {};

	let livePreviewRef;

	$: routeCount = Object.keys(rig?.index?.routes ?? {}).length;
	$: consoleCount =
		(rig?.logs?.length ?? 0) +
		(rig?.id ? ($rigEvents[rig.id]?.length ?? 0) + ($interfaceLogs[rig.id]?.length ?? 0) : 0);

	/** Reloads the running Rig interface in Live Preview. */
	export function reloadPreview() {
		livePreviewRef?.reload();
	}
</script>

<div class="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-surface-50 dark:bg-surface-900" data-testid="workshop-workbench">
	{#if !$phoneWidth}
		<div class="flex h-8 flex-none items-stretch border-b border-surface-500/30 bg-surface-100 text-xs dark:bg-surface-800" role="tablist" aria-label="Rig workbench">
			{#each [
				{ key: "preview", label: "Preview" },
				{ key: "routes", label: routeCount ? `Routes (${routeCount})` : "Routes" },
				{ key: "console", label: consoleCount ? `Console (${consoleCount})` : "Console" },
			] as item (item.key)}
				<button
					type="button"
					role="tab"
					aria-selected={tab === item.key}
					class="relative flex items-center px-3 font-semibold whitespace-nowrap {tab === item.key ? '' : 'text-dim-60 hover:text-current'}"
					data-testid="workshop-workbench-tab-{item.key}"
					on:click={() => onSelectTab(item.key)}
				>
					{item.label}
					{#if tab === item.key}<span class="absolute -bottom-px left-0 right-0 h-0.5 bg-primary-500"></span>{/if}
				</button>
			{/each}
		</div>
	{/if}

	<div class="flex min-h-0 flex-1 flex-col overflow-hidden">
		{#if tab === "preview"}
			<RigLivePreview
				bind:this={livePreviewRef}
				{rig}
				{sessionFiles}
				visible={previewVisible && tab === "preview"}
				{occluded}
				{onApprove}
				{onEnable}
			/>
		{:else if tab === "routes"}
			{#if rig}
				{#key rig.id}<RigRouteTester {rig} />{/key}
			{/if}
		{:else if rig}
			{#key rig.id}<RigConsolePane {rig} />{/key}
		{/if}
	</div>
</div>

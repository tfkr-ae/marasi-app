<script>
	// Workbench right-hand split pane for Workshop → Rigs:
	// `Preview | Routes | Console` tabs.
	// - Preview: clean placeholder slot ready for Ticket 10's Live Preview re-hosting
	// - Routes: reuses Rigging's `RoutesTab`
	// - Console: reuses Rigging's `LogsTab`
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { ExternalLink, Eye } from "lucide-svelte";
	import { openableInterface } from "../extensions/interface/manifest.js";
	import { interfacePath } from "../extensions/interface/route.js";
	import LogsTab from "../extensions/LogsTab.svelte";
	import RoutesTab from "../extensions/RoutesTab.svelte";
	import { primaryVariant } from "../launchpad/format.js";
	import { goToRoute } from "../navigation.js";
	import { phoneWidth } from "../platform.js";
	import { extensionInterfaces } from "../../stores/extensionInterfacesStore.js";

	export let rig = null;
	export let tab = "preview"; // "preview" | "routes" | "console"
	export let onSelectTab = () => {};

	$: routeCount = Object.keys(rig?.index?.routes ?? {}).length;
	$: logCount = rig?.logs?.length ?? 0;
	$: uiEntry = rig?.manifest ? openableInterface(rig.manifest) : null;
	$: canOpenInterface = Boolean(rig && $extensionInterfaces.some((e) => e.id === rig.id));
</script>

<div class="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-surface-50 dark:bg-surface-900" data-testid="workshop-workbench">
	{#if !$phoneWidth}
		<div class="flex h-8 flex-none items-stretch border-b border-surface-500/30 bg-surface-100 text-xs dark:bg-surface-800" role="tablist" aria-label="Rig workbench">
			{#each [
				{ key: "preview", label: "Preview" },
				{ key: "routes", label: routeCount ? `Routes (${routeCount})` : "Routes" },
				{ key: "console", label: logCount ? `Console (${logCount})` : "Console" },
			] as item (item.key)}
				<button
					type="button"
					role="tab"
					aria-selected={tab === item.key}
					class="relative flex items-center px-3 font-semibold {tab === item.key ? '' : 'text-dim-60 hover:text-current'}"
					data-testid="workshop-workbench-tab-{item.key}"
					on:click={() => onSelectTab(item.key)}
				>
					{item.label}
					{#if tab === item.key}<span class="absolute -bottom-px left-0 right-0 h-0.5 bg-primary-500"></span>{/if}
				</button>
			{/each}
		</div>
	{/if}

	<div class="min-h-0 flex-1 overflow-hidden">
		{#if tab === "preview"}
			<div
				class="flex h-full min-h-0 flex-col items-center justify-center gap-3 p-6 text-center text-xs"
				data-testid="workshop-preview-slot"
			>
				<Eye size={20} class="text-dim-50" aria-hidden="true" />
				{#if uiEntry}
					<p class="font-semibold">Rig interface: <span class="font-mono">{uiEntry.ui}</span></p>
					{#if rig?.status === "untrusted"}
						<p class="max-w-sm text-dim-60">
							Approve this rig before previewing its interface.
						</p>
					{:else if canOpenInterface}
						<p class="max-w-sm text-dim-60">
							Inline Live Preview mounts here in the next phase. You can open the running interface now.
						</p>
						<button
							type="button"
							class="btn btn-sm {primaryVariant($modeCurrent)}"
							on:click={() => goToRoute(interfacePath(rig.id))}
						>
							<ExternalLink size={13} class="mr-1" aria-hidden="true" />
							Open interface
						</button>
					{:else}
						<p class="max-w-sm text-dim-60">
							Enable this rig to run its interface.
						</p>
					{/if}
				{:else}
					<p class="font-semibold">No Rig interface declared</p>
					<p class="max-w-sm text-dim-60">
						Add <span class="font-mono">clients["marasi-app"].ui</span> in <span class="font-mono">manifest.json</span> to build an interactive UI for this rig.
					</p>
				{/if}
			</div>
		{:else if tab === "routes"}
			{#if rig}
				{#key rig.id}<RoutesTab ext={rig} />{/key}
			{/if}
		{:else}
			{#if rig}
				{#key rig.id}<LogsTab ext={rig} />{/key}
			{/if}
		{/if}
	</div>
</div>

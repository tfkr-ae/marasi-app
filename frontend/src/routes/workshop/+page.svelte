<script>
	// Workshop page (Variant A — Dockyard Split):
	// Standard Marasi Dock + DockHeader (`Bench | Rigs` mode switcher) beside
	// BenchWorkspace (snippets, live Lua autocomplete, Run/Stop, Bench hook,
	// History, Promote to Rig) and a clean Rigs mode placeholder ready for Ticket 09.
	import { onMount } from "svelte";
	import { getToastStore, modeCurrent } from "@skeletonlabs/skeleton";
	import { ExternalLink, Hammer, PanelLeft, Play, Plus, Save, Search } from "lucide-svelte";
	import MarasiMenu from "../../lib/components/MarasiMenu/MarasiMenu.svelte";
	import Dock from "../../lib/dock/Dock.svelte";
	import { LEDGER_DOCK } from "../../lib/dock/dock.js";
	import { rigContract } from "../../lib/autocomplete/contract.js";
	import { STATUS } from "../../lib/extensions/extensionText.js";
	import { useMenuActions } from "../../lib/keybindings/app.js";
	import { primaryVariant } from "../../lib/launchpad/format.js";
	import { goToRoute } from "../../lib/navigation.js";
	import { paneToggleMenu } from "../../lib/paneToggleMenu.js";
	import { toastDone, toastError } from "../../lib/toasts.js";
	import BenchWorkspace from "../../lib/workshop/BenchWorkspace.svelte";
	import WorkshopDock from "../../lib/workshop/WorkshopDock.svelte";
	import { connectionStore } from "../../stores/connectionStore.js";
	import { extensionsStore } from "../../stores/extensionsStore.js";
	import { layoutAreas } from "../../stores/workspaceLayoutStore.js";
	import { workshopStore } from "../../stores/workshopStore.js";

	const toastStore = getToastStore();

	let dock;
	let workshopDock;
	let benchWorkspace;
	let searchInput;

	onMount(() => {
		const stopWorkshop = workshopStore.watch();
		const stopExtensions = extensionsStore.watch();
		return () => {
			stopWorkshop();
			stopExtensions();
		};
	});

	// Keep the live Rig contract hydrated for CodeMirror Lua autocomplete.
	$: if ($connectionStore.phase === "connected" && $connectionStore.connection?.id) {
		rigContract.load($connectionStore.connection.id);
	}

	async function handlePromote(snippet) {
		try {
			const existingPackageIds = ($extensionsStore.installed ?? []).map((r) => r.packageId).filter(Boolean);
			const { rig, packageId } = await workshopStore.promoteSnippet(snippet, { existingPackageIds });
			await extensionsStore.reload();
			if (rig?.id) extensionsStore.select(rig.id);
			workshopStore.setMode("rigs");
			toastDone(toastStore, `Promoted "${snippet.name}" to Rig (${packageId})`);
		} catch (err) {
			toastError(toastStore, "Failed to promote snippet to Rig", err);
		}
	}

	function openSelectedRigInRigging() {
		const rig = $extensionsStore.selected;
		if (rig?.id) extensionsStore.select(rig.id);
		goToRoute("/extensions");
	}

	const menu = [
		{ actionId: "workshop.save", icon: Save, handler: () => benchWorkspace?.saveCurrent() },
		{ actionId: "workshop.focus-search", icon: Search, handler: () => dock?.expand(true) },
		{ actionId: "workshop.toggle-sidebar", icon: PanelLeft, handler: () => dock?.toggle() },
		{
			actionId: "workshop.new-snippet",
			icon: Plus,
			handler: () => {
				dock?.expand();
				workshopDock?.openCreate();
			},
		},
		{ actionId: "workshop.run-or-attach", icon: Play, handler: () => benchWorkspace?.runOrToggleHook() },
		...paneToggleMenu("workshop", {
			onPrettify: () => benchWorkspace?.prettifyActive(),
			onWrap: () => benchWorkspace?.toggleWrap(),
		}),
	];
	useMenuActions(menu);

	$: selectedRig = $extensionsStore.selected;
	$: selectedRigStatus = selectedRig ? (STATUS[selectedRig.status] ?? STATUS.disabled) : null;
</script>

<MarasiMenu paletteTier="page" pageName="Workshop" pageEntries={menu} />

<div class="relative flex h-full min-h-0 overflow-hidden bg-surface-50 dark:bg-surface-900" data-testid="workshop-page">
	<Dock
		bind:this={dock}
		state={layoutAreas.workshop_dock}
		limits={LEDGER_DOCK}
		stripLabel="Workshop"
		expandLabel="Show Workshop sidebar"
		searchLabel="Search Workshop"
		collapseLabel="Collapse Workshop sidebar"
		{searchInput}
	>
		<WorkshopDock
			bind:this={workshopDock}
			bind:searchInput
			onPromote={handlePromote}
		/>
	</Dock>

	{#if $workshopStore.mode === "bench"}
		<BenchWorkspace
			bind:this={benchWorkspace}
			onNewSnippet={(kind) => {
				dock?.expand();
				workshopDock?.openCreate(kind);
			}}
			onPromote={handlePromote}
		/>
	{:else}
		<section class="flex min-w-0 flex-1 flex-col bg-surface-50 dark:bg-surface-900" aria-label="Workshop Rigs" data-testid="workshop-rigs-stub">
			{#if selectedRig}
				<header class="flex h-12 flex-none items-center gap-2 border-b border-surface-500/30 px-4">
					<Hammer size={15} class="flex-none text-dim-60" aria-hidden="true" />
					<h1 class="min-w-0 truncate text-sm font-bold">{selectedRig.name}</h1>
					<span class="flex-none font-mono text-2xs text-dim-60">{selectedRig.packageId}</span>
					<span class="inline-flex flex-none items-center gap-1.5 bg-surface-500/15 px-1.5 py-0.5 text-3xs font-semibold">
						<span class="h-2 w-2 rounded-full {selectedRigStatus?.dot}" aria-hidden="true"></span>
						{selectedRigStatus?.label}
					</span>
					<span class="min-w-0 flex-1"></span>
					<button
						type="button"
						class="btn btn-sm {primaryVariant($modeCurrent)}"
						on:click={openSelectedRigInRigging}
					>
						<ExternalLink size={13} class="mr-1" aria-hidden="true" />
						Open in Rigging
					</button>
				</header>
				<div class="flex flex-1 flex-col items-start gap-2 p-4 text-xs">
					<p class="font-semibold">Installed in this project ({selectedRig.version || "0.1.0"})</p>
					{#if selectedRig.description}
						<p class="text-dim-70">{selectedRig.description}</p>
					{/if}
					<p class="text-dim-60">
						Manage settings, routes, logs, and approval on the Rigging page. Full in-Workshop file authoring and Live Preview arrive in the next phase.
					</p>
				</div>
			{:else}
				<div class="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
					<p class="text-sm font-bold">No rigs installed yet</p>
					<p class="max-w-sm text-xs text-dim-60">
						Promote a Bench snippet into a Rig, or install a `.marasi-rig` package from Rigging.
					</p>
					<button
						type="button"
						class="btn btn-sm {primaryVariant($modeCurrent)}"
						on:click={() => goToRoute("/extensions")}
					>
						Open Rigging
					</button>
				</div>
			{/if}
		</section>
	{/if}
</div>

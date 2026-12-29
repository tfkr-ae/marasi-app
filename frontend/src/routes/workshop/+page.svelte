<script>
	// Workshop page (Variant A — Dockyard Split):
	// Standard Marasi Dock + DockHeader (`Bench | Rigs` mode switcher) beside
	// BenchWorkspace (snippets, Run/Stop, Bench hook, History, Promote to Rig)
	// and RigWorkspace (multi-file Rig authoring, `+ New Rig`, Save & Reload,
	// conflict handling, Workbench split, and mobile swipeable package file bar).
	import { onMount } from "svelte";
	import { page } from "$app/stores";
	import { getModalStore, getToastStore } from "@skeletonlabs/skeleton";
	import { PanelLeft, Play, Plus, Save, Search } from "lucide-svelte";
	import MarasiMenu from "../../lib/components/MarasiMenu/MarasiMenu.svelte";
	import Dock from "../../lib/dock/Dock.svelte";
	import { LEDGER_DOCK } from "../../lib/dock/dock.js";
	import { rigContract } from "../../lib/autocomplete/contract.js";
	import { useMenuActions } from "../../lib/keybindings/app.js";
	import { paneToggleMenu } from "../../lib/paneToggleMenu.js";
	import { toastDone, toastError } from "../../lib/toasts.js";
	import BenchWorkspace from "../../lib/workshop/BenchWorkspace.svelte";
	import RigWorkspace from "../../lib/workshop/RigWorkspace.svelte";
	import WorkshopDock from "../../lib/workshop/WorkshopDock.svelte";
	import { connectionStore } from "../../stores/connectionStore.js";
	import { extensionsStore } from "../../stores/extensionsStore.js";
	import { layoutAreas } from "../../stores/workspaceLayoutStore.js";
	import { workshopRigsStore } from "../../stores/workshopRigsStore.js";
	import { workshopStore } from "../../stores/workshopStore.js";

	const modalStore = getModalStore();
	const toastStore = getToastStore();

	let dock;
	let workshopDock;
	let benchWorkspace;
	let rigWorkspace;
	let searchInput;
	let lastQueryHandled = "";

	onMount(() => {
		const stopWorkshop = workshopStore.watch();
		const stopExtensions = extensionsStore.watch();
		return () => {
			stopWorkshop();
			stopExtensions();
		};
	});

	// Keep the live Rig contract hydrated for CodeMirror Lua & manifest autocomplete.
	$: if ($connectionStore.phase === "connected" && $connectionStore.connection?.id) {
		rigContract.load($connectionStore.connection.id);
	}

	// Honor `/workshop?mode=rigs&rig=<id>` links from Rigging's "Open in Workshop".
	$: {
		const query = $page.url.search;
		if (query && query !== lastQueryHandled) {
			lastQueryHandled = query;
			const params = $page.url.searchParams;
			const mode = params.get("mode");
			const rigId = params.get("rig");
			if (mode === "rigs" || rigId) {
				workshopStore.setMode("rigs");
				if (rigId) workshopRigsStore.selectRig(rigId);
			} else if (mode === "bench") {
				workshopStore.setMode("bench");
			}
		}
	}

	function openNewRigModal() {
		modalStore.trigger({ type: "component", component: "NewWorkshopRig" });
	}

	async function handlePromote(snippet) {
		try {
			const existingPackageIds = ($extensionsStore.installed ?? []).map((r) => r.packageId).filter(Boolean);
			const { rig, packageId, mainFile } = await workshopStore.promoteSnippet(snippet, { existingPackageIds });
			await extensionsStore.reload();
			workshopStore.setMode("rigs");
			if (rig?.id) {
				await workshopRigsStore.selectRig(rig.id, { file: mainFile });
			}
			toastDone(toastStore, `Promoted "${snippet.name}" to Rig (${packageId})`);
		} catch (err) {
			toastError(toastStore, "Failed to promote snippet to Rig", err);
		}
	}

	const menu = [
		{
			actionId: "workshop.save",
			icon: Save,
			handler: () => ($workshopStore.mode === "rigs" ? rigWorkspace?.saveCurrent() : benchWorkspace?.saveCurrent()),
		},
		{ actionId: "workshop.focus-search", icon: Search, handler: () => dock?.expand(true) },
		{ actionId: "workshop.toggle-sidebar", icon: PanelLeft, handler: () => dock?.toggle() },
		{
			actionId: "workshop.new-snippet",
			icon: Plus,
			handler: () => {
				if ($workshopStore.mode === "rigs") {
					openNewRigModal();
				} else {
					dock?.expand();
					workshopDock?.openCreate();
				}
			},
		},
		{
			actionId: "workshop.run-or-attach",
			icon: Play,
			handler: () => {
				if ($workshopStore.mode === "bench") benchWorkspace?.runOrToggleHook();
			},
		},
		...paneToggleMenu("workshop", {
			onPrettify: () =>
				$workshopStore.mode === "rigs" ? rigWorkspace?.prettifyActive() : benchWorkspace?.prettifyActive(),
			onWrap: () => ($workshopStore.mode === "rigs" ? rigWorkspace?.toggleWrap() : benchWorkspace?.toggleWrap()),
		}),
	];
	useMenuActions(menu);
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
			onNewRig={openNewRigModal}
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
		<RigWorkspace
			bind:this={rigWorkspace}
			onNewRig={openNewRigModal}
		/>
	{/if}
</div>

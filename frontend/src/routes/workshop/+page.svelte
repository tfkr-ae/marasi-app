<script>
	// Workshop page (Variant A — Dockyard Split):
	// Standard Marasi Dock + DockHeader (`Bench | Rigs` mode switcher) beside
	// BenchWorkspace (snippets, Run/Stop, Bench hook, History, Promote to Rig)
	// and RigWorkspace (multi-file Rig authoring, `+ New Rig`, Save & Reload,
	// conflict handling, Live Preview / Route Tester / Unified Console workbench,
	// and mobile swipeable package file bar).
	import { onDestroy, onMount } from "svelte";
	import { page } from "$app/stores";
	import { getModalStore, getToastStore } from "@skeletonlabs/skeleton";
	import {
		ArrowLeftRight,
		Eye,
		FilePlus2,
		Hammer,
		PanelLeft,
		Play,
		Plus,
		RotateCw,
		Route,
		Save,
		Search,
		Terminal,
	} from "lucide-svelte";
	import MarasiMenu from "../../lib/components/MarasiMenu/MarasiMenu.svelte";
	import Dock from "../../lib/dock/Dock.svelte";
	import { LEDGER_DOCK } from "../../lib/dock/dock.js";
	import { rigContract } from "../../lib/autocomplete/contract.js";
	import { toastRefusal } from "../../lib/extensions/extensionText.js";
	import { useMenuActions, workshopMode } from "../../lib/keybindings/app.js";
	import { FACTORY_ACTIONS } from "../../lib/keybindings/catalog.js";
	import { paneToggleMenu } from "../../lib/paneToggleMenu.js";
	import { phoneWidth } from "../../lib/platform.js";
	import { toastDone } from "../../lib/toasts.js";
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

	// Publish Workshop's active mode so `workshop.bench` and `workshop.rigs`
	// keybinding contexts follow it (same pattern as Checkpoint's Items | Rules).
	$: workshopMode.set($workshopStore.mode);
	onDestroy(() => workshopMode.set("bench"));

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
		modalStore.trigger({
			type: "component",
			component: "NewWorkshopRig",
			toggleAction: "workshop.rigs.new-rig",
		});
	}

	async function handlePromote(snippet) {
		const at = extensionsStore.bind();
		try {
			const existingPackageIds = ($extensionsStore.installed ?? []).map((r) => r.packageId).filter(Boolean);
			const { rig, packageId, mainFile } = await workshopStore.promoteSnippet(snippet, { existingPackageIds });
			if (!at.live()) return;
			await extensionsStore.reload();
			if (!at.live()) return;
			workshopStore.setMode("rigs");
			if (rig?.id) {
				await workshopRigsStore.selectRig(rig.id, { file: mainFile });
				if (!at.live()) return;
			}
			toastDone(toastStore, `Promoted "${snippet.name}" (${packageId})`);
		} catch (err) {
			toastRefusal(toastStore, "Could not promote snippet", err);
		}
	}

	const menu = [
		// Shared `workshop` actions
		{ actionId: "workshop.focus-search", icon: Search, handler: () => dock?.expand(true) },
		{ actionId: "workshop.toggle-sidebar", icon: PanelLeft, handler: () => dock?.toggle() },
		{
			actionId: "workshop.switch-mode",
			icon: ArrowLeftRight,
			handler: () => workshopStore.setMode($workshopStore.mode === "bench" ? "rigs" : "bench"),
		},
		...paneToggleMenu("workshop", {
			onPrettify: () =>
				$workshopStore.mode === "rigs" ? rigWorkspace?.prettifyActive() : benchWorkspace?.prettifyActive(),
			onWrap: () => ($workshopStore.mode === "rigs" ? rigWorkspace?.toggleWrap() : benchWorkspace?.toggleWrap()),
		}),
		// `workshop.bench` actions
		{
			actionId: "workshop.bench.save",
			icon: Save,
			handler: () => benchWorkspace?.saveCurrent(),
		},
		{
			actionId: "workshop.bench.new-snippet",
			icon: Plus,
			handler: () => {
				dock?.expand();
				workshopDock?.openCreate();
			},
		},
		{
			actionId: "workshop.bench.run-or-attach",
			icon: Play,
			handler: () => benchWorkspace?.runOrToggleHook(),
		},
		{
			actionId: "workshop.bench.promote-to-rig",
			icon: Hammer,
			handler: () => {
				const selected = $workshopStore.selected;
				if (selected) handlePromote(selected);
			},
		},
		// `workshop.rigs` actions
		{
			actionId: "workshop.rigs.save",
			icon: Save,
			handler: () => rigWorkspace?.saveCurrent(),
		},
		{
			actionId: "workshop.rigs.new-rig",
			icon: Plus,
			handler: openNewRigModal,
		},
		{
			actionId: "workshop.rigs.new-file",
			icon: FilePlus2,
			handler: () => {
				if ($phoneWidth) {
					rigWorkspace?.openNewFile();
				} else {
					dock?.expand();
					workshopDock?.openCreateFile();
				}
			},
		},
		{
			actionId: "workshop.rigs.reload-preview",
			icon: RotateCw,
			handler: () => rigWorkspace?.reloadPreview(),
		},
		{
			actionId: "workshop.rigs.show-preview",
			icon: Eye,
			handler: () => rigWorkspace?.showWorkbenchTab("preview"),
		},
		{
			actionId: "workshop.rigs.show-routes",
			icon: Route,
			handler: () => rigWorkspace?.showWorkbenchTab("routes"),
		},
		{
			actionId: "workshop.rigs.show-console",
			icon: Terminal,
			handler: () => rigWorkspace?.showWorkbenchTab("console"),
		},
	];
	useMenuActions(menu);

	// ⌘K shows shared Workshop actions plus the active mode's actions.
	const contextOf = new Map(FACTORY_ACTIONS.map((action) => [action.id, action.context]));
	$: menuEntries = menu.filter((entry) =>
		["workshop", `workshop.${$workshopStore.mode}`].includes(contextOf.get(entry.actionId)),
	);
</script>

<MarasiMenu paletteTier="page" pageName="Workshop" pageEntries={menuEntries} />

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

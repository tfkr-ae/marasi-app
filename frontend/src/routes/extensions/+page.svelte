<script>
	// The Extensions page: the dock lists what is installed in the project, or
	// the library, and the workspace shows the selected one: a library package,
	// or an extension with a strip for what it waits for or its error, and its
	// tabs. State lives in extensionsStore and extensionLibrary (see
	// stores/createExtensionsStore.js and createExtensionLibrary.js); while the
	// page is open it watches both.
	import { onMount, tick } from "svelte";
	import { PanelLeft, Search } from "lucide-svelte";
	import Dock from "../../lib/dock/Dock.svelte";
	import { LEDGER_DOCK } from "../../lib/dock/dock.js";
	import MarasiMenu from "../../lib/components/MarasiMenu/MarasiMenu.svelte";
	import { useMenuActions } from "../../lib/keybindings/app.js";
	import { goToRoute } from "../../lib/navigation.js";
	import { phoneWidth } from "../../lib/platform.js";
	import { extensionsApp } from "../../lib/extensions/app.js";
	import { replaceFromLibrary, reviewExtension } from "../../lib/extensions/approval.js";
	import { interfacesSettingPath, toastRefusal } from "../../lib/extensions/extensionText.js";
	import ExtensionHeader from "../../lib/extensions/ExtensionHeader.svelte";
	import ExtensionsDock from "../../lib/extensions/ExtensionsDock.svelte";
	import LibraryPackage from "../../lib/extensions/LibraryPackage.svelte";
	import StateStrip from "../../lib/extensions/StateStrip.svelte";
	import { tabsFor } from "../../lib/extensions/tabs.js";
	import { addInstalledToLibrary } from "../../lib/extensions/toLibrary.js";
	import { extensionLibrary } from "../../stores/extensionLibraryStore.js";
	import { extensionsStore } from "../../stores/extensionsStore.js";
	import { selectedAgreed } from "../../stores/interfaceApprovalsStore.js";
	import { interfaceStarts } from "../../stores/interfaceStartsStore.js";
	import { startsWithProject } from "../../stores/createInterfaceStarts.js";
	import { layoutAreas } from "../../stores/workspaceLayoutStore.js";

	const app = extensionsApp();
	const { modalStore } = app;
	let dock;
	let searchInput;
	let shown = [];

	onMount(() => extensionsStore.watch());
	onMount(() => extensionLibrary.watch());

	$: inLibrary = $extensionsStore.place === "library";
	$: pkg = $extensionLibrary.selected;
	$: ext = $extensionsStore.selected;
	$: ({ tabs, open } = tabsFor($extensionsStore.tab, $phoneWidth));

	// Goes to the first API key that isn't set. Only a phone has the Settings
	// tab: elsewhere it opens the Overview, which holds them.
	async function addKey() {
		extensionsStore.setTab("settings");
		await tick();
		document.querySelector("[data-testid=extensions-page] [data-missing-key]")?.focus();
	}

	// Only one that would start otherwise.
	$: held = $interfaceStarts.held.includes(ext?.packageId) && startsWithProject({ ...$interfaceStarts, held: [] }, ext?.packageId, $selectedAgreed);
	const startHeld = () => interfaceStarts.release(ext.packageId).catch((err) => toastRefusal(app.toastStore, "Interface not started", err));

	// The buttons of the strips under the header, by strip.
	let working = false;
	const during = (run) => async () => {
		working = true;
		await run();
		working = false;
	};
	$: stripActions = {
		approval: [{ label: "Review", primary: true, onClick: () => reviewExtension(app, ext.id) }],
		keys: [{ label: "Add key", onClick: addKey }],
		"interfaces-off": [{ label: "Open Settings", onClick: () => goToRoute(interfacesSettingPath) }],
		held: [{ label: "Start", disabled: working, onClick: during(startHeld) }],
		library: [
			{ label: "Add to library", disabled: working, onClick: during(() => addInstalledToLibrary(app, ext)) },
			{ label: `Replace with ${ext?.libraryVersion}`, disabled: working, onClick: during(() => replaceFromLibrary(app, ext.packageId)) },
		],
	};

	// ↑/↓ move the selection through what the dock lists, outside fields,
	// editors and modals. Focus on a row goes along.
	async function onKeydown(event) {
		if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
		if (event.metaKey || event.ctrlKey || event.altKey || $modalStore.length) return;
		if (event.target?.closest?.("input, textarea, select, [contenteditable], .cm-editor")) return;
		const at = shown.findIndex((e) => (inLibrary ? e.packageId === pkg?.packageId : e.id === ext?.id));
		const next = shown[at < 0 ? 0 : at + (event.key === "ArrowDown" ? 1 : -1)];
		if (!shown.length) return;
		event.preventDefault();
		if (!next) return;
		if (inLibrary) extensionLibrary.select(next.packageId);
		else extensionsStore.select(next.id);
		const list = event.target?.closest?.("[role=listbox]");
		await tick();
		list?.querySelector("[aria-selected=true]")?.focus();
	}

	const menu = [
		{ actionId: "extensions.focus-search", icon: Search, handler: () => dock?.expand(true) },
		{ actionId: "extensions.toggle-sidebar", icon: PanelLeft, handler: () => dock?.toggle() },
	];
	useMenuActions(menu);
</script>

<svelte:window on:keydown={onKeydown} />
<MarasiMenu paletteTier="page" pageName="Extensions" pageEntries={menu} />

<div class="relative flex h-full min-h-0 overflow-hidden bg-surface-50 dark:bg-surface-900" data-testid="extensions-page">
	<Dock
		bind:this={dock}
		state={layoutAreas.extensions_dock}
		limits={LEDGER_DOCK}
		stripLabel="Extensions"
		expandLabel="Show extensions"
		searchLabel="Search extensions"
		collapseLabel="Collapse extensions"
		{searchInput}
	>
		<ExtensionsDock bind:shown bind:searchInput />
	</Dock>

	{#if inLibrary}
		{#if pkg}
			<section class="flex min-w-0 flex-1 flex-col" aria-label={pkg.name}>
				{#key pkg.packageId}<LibraryPackage {pkg} />{/key}
			</section>
		{:else if $extensionLibrary.loaded}
			<p class="flex-1 p-4 text-xs text-dim-60">No extensions yet</p>
		{/if}
	{:else if ext}
		<section class="flex min-w-0 flex-1 flex-col" aria-label={ext.name}>
			{#key ext.id}<ExtensionHeader {ext} />{/key}
			<StateStrip {ext} {held} actions={stripActions} />
			<div class="flex h-9 flex-none items-stretch border-b border-surface-500/30 text-xs {$phoneWidth ? '' : 'px-2'}" role="tablist" aria-label="Extension">
				{#each tabs as tab (tab.key)}
					<button
						type="button"
						role="tab"
						aria-selected={tab === open}
						class="relative flex items-center justify-center px-3 {$phoneWidth ? 'flex-1' : ''} {tab === open ? 'font-bold' : 'text-dim-70 hover:text-current'}"
						on:click={() => extensionsStore.setTab(tab.key)}
					>
						{tab.label}{#if tab === open}<span class="absolute -bottom-px left-0 right-0 h-0.5 bg-primary-500"></span>{/if}
					</button>
				{/each}
			</div>
			<div class="min-h-0 flex-1" role="tabpanel" aria-label={open.label}>
				{#key ext.id}<svelte:component this={open.component} {ext} />{/key}
			</div>
		</section>
	{:else if $extensionsStore.loaded}
		<p class="flex-1 p-4 text-xs text-dim-60">No extensions yet</p>
	{/if}
</div>

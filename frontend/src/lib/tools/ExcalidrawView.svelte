<script>
	// The Excalidraw workspace: kept mounted inside the root layout's `{#key $pagesKey}`
	// once first visited so warm route switches back to /excalidraw are instant
	// without tearing down and remounting the React/Excalidraw tree.
	import { onDestroy, onMount } from "svelte";
	import { projectData } from "../../stores/projectData.js";
	import { get } from "svelte/store";
	import { getModalStore, getToastStore, modeCurrent } from "@skeletonlabs/skeleton";
	import { Copy, FilePlus, Keyboard, Paperclip, PanelRight, Pencil, Replace, Trash2 } from "lucide-svelte";
	import MarasiMenu from "../components/MarasiMenu/MarasiMenu.svelte";
	import { registerMenuActions } from "../keybindings/app.js";
	import { goToRoute } from "../navigation.js";
	import DocumentTabs from "./DocumentTabs.svelte";
	import DocumentStatusBanner from "./DocumentStatusBanner.svelte";
	import ExcalidrawIsland from "./ExcalidrawIsland.svelte";
	import InsertPanel from "./InsertPanel.svelte";
	import AttachDialog from "./AttachDialog.svelte";
	import { createCardEmbed } from "./cardEmbed.js";
	import { drawingCards, drawings, setCanvasSize, toolDocuments } from "./documents.js";
	import { deleteDocument, renameDocument, switchDocument } from "./documentPrompts.js";
	import { createDocumentResolution, toastDocumentError } from "./documentResolution.js";
	import { drawingKind } from "./toolDocuments.js";
	import { DRAG_TYPE, sourceOfLink } from "./cards.js";
	import { createDrawingPage } from "./drawingPage.js";
	import { DRAWING_FORMATS, drawingFile } from "./drawingFile.js";
	import { pairRows } from "../../stores/pairRowsStore.js";
	import { neutralVariant, primaryVariant } from "../launchpad/format.js";
	import { logbookStore } from "../../stores/logbookStore.js";
	import { ledgerStore } from "../../stores/ledgerStore.js";
	import { toastError } from "../toasts.js";

	export let active = true;

	const modalStore = getModalStore();
	const toastStore = getToastStore();
	onMount(() => {
		projectData.ensureLoaded("tool-documents").catch((err) => console.error("Loading drawings failed:", err));
	});
	let island;
	let host;
	let api = null;
	let lib = null;
	let showInsert = false;
	let stopApiChange = null;

	$: current = $drawings.items.find((d) => d.id === $drawings.openId) ?? $drawings.items[0];
	$: currentKey = current ? (current.clientKey ?? current.id) : null;
	// Track the stable clientKey so promoting a local blank drawing to a server UUID never resets api or remounts.
	$: if (currentKey) resetApi(currentKey);
	$: if (active && current && !current.loaded && !current.loading && !current.loadError) {
		drawings.ensureLoaded(current.id).catch(() => {});
	}

	let apiDrawing = null;
	function resetApi(key) {
		if (apiDrawing === key) return;
		apiDrawing = key;
		api = null;
		stopApiChange?.();
		stopApiChange = null;
	}

	let appliedRemoteKey = null;
	let appliedRemoteVersion = 0;
	$: if (current) {
		const key = current.clientKey ?? current.id;
		const version = current.remoteVersion ?? 0;
		if (key !== appliedRemoteKey) {
			appliedRemoteKey = key;
			appliedRemoteVersion = version;
		} else if (version !== appliedRemoteVersion) {
			appliedRemoteVersion = version;
			if (current.loaded) {
				island?.applyRemoteScene(current.scene, current.files);
				if (active && api) drawingPage.trackPairs(api.getSceneElements());
			}
		}
	}

	const unregisterFlush = toolDocuments.registerFlushSource(() => island?.flush());

	const rename = (id) => renameDocument(modalStore, drawings, id, "drawing");
	const retrySave = (id) => {
		island?.flush();
		return drawings.retrySave(id);
	};
	const remove = (id) => {
		if (current && (id === current.id || id === current.clientKey)) island?.flush();
		return deleteDocument(modalStore, drawings, id, "drawing", drawingKind.isEmpty, { toastStore });
	};
	const retryLoad = () => {
		if (!current) return;
		drawings.ensureLoaded(current.id).catch(() => {});
	};
	async function duplicateCurrent() {
		if (!current) return;
		island?.flush();
		try {
			await drawings.duplicate(current.id);
		} catch (err) {
			toastDocumentError(toastStore, "Duplicate failed", err, "drawing");
		}
	}

	const resolution = createDocumentResolution({
		documents: drawings,
		kindName: "drawing",
		toastStore,
		getCurrent: () => current,
		flush: () => island?.flush(),
	});
	const { activeAction } = resolution;

	function canvasSize() {
		const box = host?.getBoundingClientRect();
		return box && box.width > 0 && box.height > 0 ? { width: box.width, height: box.height } : null;
	}

	const drawingPage = createDrawingPage({
		pairRows: { track: pairRows.track, rows: () => get(pairRows) },
		drawingCards,
		setCanvasSize,
		goto: goToRoute,
		ledger: ledgerStore,
		logbook: logbookStore,
		onOpenError: (message) => toastError(toastStore, message),
	});
	const openSource = drawingPage.openSource;

	function onReady(readyApi, readyLib) {
		api = readyApi;
		lib = readyLib;
		stopApiChange?.();
		stopApiChange = api.onChange((elements, appState) => {
			cards.noteChange(elements, appState);
			if (active) drawingPage.trackPairs(elements);
		});
		if (active) drawingPage.trackPairs(api.getSceneElements());
	}

	function addCard(source, last = null, drop = null) {
		if (!api || !lib) return;
		drawingPage.addCard({ api, lib, drawingId: current.id, size: canvasSize() }, source, last, drop);
	}

	const cards = createCardEmbed({ excalidraw: () => (api && lib ? { api, lib } : null), onOpen: openSource });
	const { embed } = cards;

	function onDragOver(event) {
		if (event.dataTransfer?.types?.includes(DRAG_TYPE)) {
			event.preventDefault();
			event.dataTransfer.dropEffect = "copy";
		}
	}

	function onDrop(event) {
		const raw = event.dataTransfer?.getData(DRAG_TYPE);
		if (!raw || !api) return;
		event.preventDefault();
		event.stopPropagation();
		const { source, last } = JSON.parse(raw);
		const point = lib.viewportCoordsToSceneCoords({ clientX: event.clientX, clientY: event.clientY }, api.getAppState());
		addCard(source, last, point);
	}

	function openAttach() {
		if (!api || !lib || !current) return;
		island?.flush();
		const drawing = current;
		const [readyApi, readyLib] = [api, lib];
		modalStore.trigger({
			type: "component",
			component: {
				ref: AttachDialog,
				props: {
					documents: drawings,
					docId: drawing.id,
					formats: DRAWING_FORMATS,
					makeFile: (format) => drawingFile(readyLib, readyApi, drawing.name, format),
				},
			},
			toggleAction: "excalidraw.attach",
		});
	}

	const menu = [
		{ actionId: "excalidraw.new-drawing", icon: FilePlus, handler: () => drawings.create() },
		{
			actionId: "excalidraw.switch-drawing",
			icon: Replace,
			handler: () => switchDocument(modalStore, drawings, "drawing", "excalidraw.switch-drawing"),
		},
		{ actionId: "excalidraw.rename-drawing", icon: Pencil, handler: () => rename(current.id) },
		{ actionId: "excalidraw.duplicate-drawing", icon: Copy, handler: duplicateCurrent },
		{ actionId: "excalidraw.delete-drawing", icon: Trash2, handler: () => remove(current.id) },
		{ actionId: "excalidraw.insert", icon: PanelRight, handler: () => (showInsert = !showInsert) },
		{ actionId: "excalidraw.attach", icon: Paperclip, handler: openAttach },
		{ actionId: "excalidraw.shortcuts", icon: Keyboard, handler: () => island?.openHelp() },
	];

	let unregisterMenu = null;
	let wasActive = active;
	$: if (active && !unregisterMenu) {
		unregisterMenu = registerMenuActions(menu);
	} else if (!active && unregisterMenu) {
		unregisterMenu();
		unregisterMenu = null;
	}

	$: if (active !== wasActive) {
		wasActive = active;
		if (active) {
			if (current?.loaded && current?.scene?.elements) {
				island?.syncExternalElements(current.scene.elements);
			}
			if (api) {
				drawingPage.trackPairs(api.getSceneElements());
			}
			requestAnimationFrame(() => island?.refresh());
		} else {
			island?.flush();
			if (current) drawings.flush(current.id);
			const size = canvasSize();
			if (size) setCanvasSize(size);
			drawingPage.stopTracking();
			showInsert = false;
		}
	}

	onDestroy(() => {
		unregisterFlush();
		toolDocuments.setEditorPending("excalidraw", false);
		unregisterMenu?.();
		island?.flush();
		if (current) drawings.flush(current.id);
		const size = canvasSize();
		if (size) setCanvasSize(size);
		stopApiChange?.();
		drawingPage.stopTracking();
	});
</script>

{#if active}
	<MarasiMenu paletteTier="page" pageName="Excalidraw" pageEntries={menu} />
{/if}

<div class="flex h-full min-h-0 flex-col" data-testid="excalidraw-page">
	<DocumentTabs documents={drawings} noun="drawing" onRename={rename} onDelete={remove} onRetry={retrySave}>
		<button
			type="button"
			class="btn btn-sm {showInsert ? primaryVariant($modeCurrent) : neutralVariant($modeCurrent)}"
			aria-pressed={showInsert}
			data-testid="excalidraw-insert"
			on:click={() => (showInsert = !showInsert)}>Insert</button
		>
		<button
			type="button"
			class="btn btn-sm {neutralVariant($modeCurrent)}"
			data-testid="excalidraw-attach"
			disabled={!api}
			on:click={openAttach}>Attach…</button
		>
	</DocumentTabs>
	<DocumentStatusBanner
		doc={current}
		activeAction={$activeAction}
		onKeepMine={resolution.keepMine}
		onLoadTheirs={resolution.loadTheirs}
		onSaveCopy={resolution.saveCopy}
		onSaveAsNew={resolution.saveAsNew}
		onDiscard={resolution.discardDetached}
	/>
	<div class="flex min-h-0 flex-1">
		<!-- svelte-ignore a11y-no-static-element-interactions -->
		<div class="relative min-w-0 flex-1" bind:this={host} on:dragover|capture={onDragOver} on:drop|capture={onDrop}>
			{#if current && current.loaded}
				{#key currentKey}
					<ExcalidrawIsland
						bind:this={island}
						drawing={current}
						viewport={drawings.viewport(current.id)}
						dark={!$modeCurrent}
						onChange={drawings.change}
						onViewport={drawings.setViewport}
						onLeave={drawings.flush}
						onPending={(pending) => toolDocuments.setEditorPending("excalidraw", pending)}
						{onReady}
						{embed}
						onOpenLink={(link) => {
							const source = sourceOfLink(link);
							if (source) openSource(source, null);
						}}
					/>
				{/key}
			{:else if current?.loadError}
				<div
					class="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-surface-50/80 p-4 text-center text-xs dark:bg-surface-900/80"
					data-testid="drawing-load-error"
				>
					<span role="status" aria-live="polite">
						Couldn't load drawing: {current.loadError.message}
					</span>
					<button
						type="button"
						class="btn btn-sm rounded-none {neutralVariant($modeCurrent)}"
						disabled={Boolean(current.loading)}
						on:click={retryLoad}
					>
						Retry
					</button>
				</div>
			{:else}
				<div
					class="absolute inset-0 flex items-center justify-center bg-surface-50/80 text-xs dark:bg-surface-900/80"
					role="status"
					aria-live="polite"
				>
					Loading drawing…
				</div>
			{/if}
		</div>
		{#if showInsert}
			<aside class="flex w-80 max-w-[60%] shrink-0 flex-col border-l border-surface-500/30 bg-surface-50 dark:bg-surface-900">
				<InsertPanel onPick={(source, row) => addCard(source, source.kind === "pair" ? row : null)} onClose={() => (showInsert = false)} />
			</aside>
		{/if}
	</div>
</div>

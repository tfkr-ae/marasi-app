<script>
	// Workshop Rigs workspace (Variant A — Dockyard Split):
	// - Top toolbar with rig name, active file path, Development badge, status,
	//   unsaved counter, Revert, Add to library, Export `.marasi-rig`, Save & Reload (`⌘S`)
	// - Calm inline banners (409 conflict Reload/Overwrite, untrusted Approve & Run,
	//   save/load errors, minified HTML Edit anyway)
	// - Desktop: draggable Editor | Workbench (Preview | Routes | Console) split
	// - Phone (`phoneWidth`): `Code | Preview | Routes | Console` tabs, with a
	//   horizontal scrollable package file bar + touch swipe (`swipePanes`) inside `Code`.
	import { onDestroy, tick } from "svelte";
	import { getDrawerStore, getModalStore, getToastStore, modeCurrent } from "@skeletonlabs/skeleton";
	import {
		BookmarkPlus,
		Download,
		FileArchive,
		Hammer,
		Lock,
		Plus,
		RotateCcw,
		Save,
		Sparkles,
		Upload,
		WrapText,
	} from "lucide-svelte";
	import { extensionsApp } from "../extensions/app.js";
	import { reviewExtension } from "../extensions/approval.js";
	import { STATUS, toastRefusal } from "../extensions/extensionText.js";
	import { pickFile } from "../extensions/pickFile.js";
	import { rigSkillModal } from "../extensions/rigSkill.js";
	import { addInstalledToLibrary } from "../extensions/toLibrary.js";
	import { menuDispatcher } from "../keybindings/app.js";
	import { neutralVariant, primaryVariant } from "../launchpad/format.js";
	import { shortcutTooltip } from "../ledger/drawerPresentation.js";
	import { confirmModal, promptModal } from "../modals.js";
	import { goToRoute } from "../navigation.js";
	import { swipePanes } from "../paneSwipe.js";
	import { mobile, phoneWidth } from "../platform.js";
	import { startResizeDrag } from "../resizeDrag.js";
	import { toastDone, toastError } from "../toasts.js";
	import { lineWrap, paneWrap } from "../../stores.js";
	import { extensionsStore } from "../../stores/extensionsStore.js";
	import { layoutAreas } from "../../stores/workspaceLayoutStore.js";
	import { workshopRigsStore } from "../../stores/workshopRigsStore.js";
	import { clampWorkshopSplit, handleTablistKeydown } from "./benchView.js";
	import RigBanners from "./RigBanners.svelte";
	import RigBinaryViewer from "./RigBinaryViewer.svelte";
	import RigCodeEditor from "./RigCodeEditor.svelte";
	import RigWorkbenchPane from "./RigWorkbenchPane.svelte";
	import { fileLanguage, isBinaryFileEntry, isReadOnlyFile } from "./rigFiles.js";
	import { importPickedAsset } from "./uploadAsset.js";

	export let onNewRig = () => {};

	const app = extensionsApp();
	const drawerStore = getDrawerStore();
	const modalStore = getModalStore();
	const toastStore = getToastStore();
	const splitArea = layoutAreas.workshop_split;
	const dockArea = layoutAreas.workshop_dock;

	const MOBILE_TABS = [
		{ key: "code", label: "Code" },
		{ key: "preview", label: "Preview" },
		{ key: "routes", label: "Routes" },
		{ key: "console", label: "Console" },
	];
	const MOBILE_TAB_KEYS = MOBILE_TABS.map((t) => t.key);

	let editorRef;
	let workbenchRef;
	let splitHostEl;
	let mobileFileBarEl;
	let dragging = false;
	let liveSplit = null;
	let stopDrag = null;
	let addingLibrary = false;
	let exporting = false;

	$: primary = primaryVariant($modeCurrent);
	$: neutral = neutralVariant($modeCurrent);
	$: rig = $workshopRigsStore.selectedRig;
	$: session = $workshopRigsStore.session;
	$: dirtyPaths = $workshopRigsStore.dirtyPaths;
	$: isDirty = $workshopRigsStore.isDirty;
	$: orderedPaths = $workshopRigsStore.orderedPaths;
	$: activeFile = $workshopRigsStore.activeFile;
	$: activeEntry = $workshopRigsStore.activeEntry;
	$: activeIsBinary = $workshopRigsStore.activeFileIsBinary;
	$: activeIsReadOnly = $workshopRigsStore.activeFileIsReadOnly;
	$: minifiedLocked = $workshopRigsStore.activeFileMinifiedLocked;
	$: editorReadOnly = activeIsReadOnly || minifiedLocked;
	$: langInfo = fileLanguage(activeFile);
	$: rigStatus = rig ? (STATUS[rig.status] ?? STATUS.disabled) : null;
	$: rigWillHoldUntrusted = Boolean(
		rig &&
			rig.status !== "enabled" &&
			rig.status !== "disabled" &&
			!session?.trustedInSession,
	);
	$: editorSplit = liveSplit ?? $splitArea.split;
	$: workbenchTab = $workshopRigsStore.workbenchTab;
	$: mobileTab = $workshopRigsStore.mobileTab;
	$: effectiveWorkbenchTab = $phoneWidth ? (mobileTab === "code" ? workbenchTab : mobileTab) : workbenchTab;
	$: previewVisible = $phoneWidth ? mobileTab === "preview" : workbenchTab === "preview";
	$: previewOccluded = $modalStore.length > 0 || $drawerStore.open || ($phoneWidth && !$dockArea.collapsed);
	$: activeFileIndex = Math.max(0, orderedPaths.indexOf(activeFile));

	$: prettifyTitle = shortcutTooltip("Prettify file", "workshop.toggle-prettify", $menuDispatcher);
	$: wrapTitle = shortcutTooltip("Wrap lines", "workshop.toggle-word-wrap", $menuDispatcher);

	// Auto-load the selected rig's files whenever the rig changes and has no session yet.
	$: if (rig?.id && !session) {
		workshopRigsStore.selectRig(rig.id);
	}

	// Keep the active file pill visible in the horizontal mobile file bar.
	$: if ($phoneWidth && activeFile && mobileFileBarEl) {
		tick().then(() => {
			const pill = mobileFileBarEl?.querySelector("[aria-selected='true']");
			const reducedMotion =
				typeof window !== "undefined" &&
				window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
			pill?.scrollIntoView?.({
				behavior: reducedMotion ? "auto" : "smooth",
				block: "nearest",
				inline: "center",
			});
		});
	}

	/** Focuses the active Rig code editor. */
	export function focusEditor() {
		editorRef?.focus();
	}

	/** Prettifies the active text file as an undoable edit. */
	export async function prettifyActive() {
		if (!rig || !activeFile || activeIsBinary || editorReadOnly || !editorRef) return;
		if (!langInfo.prettifyFormat) return;
		try {
			await editorRef.prettifyActive();
		} catch {
			toastError(toastStore, `Could not prettify ${activeFile}`);
		}
	}

	/** Toggles line wrapping. */
	export function toggleWrap() {
		paneWrap.toggle();
	}

	/** Reloads the selected rig's Live Preview interface. */
	export function reloadPreview() {
		workbenchRef?.reloadPreview();
	}

	/** Switches the Rig workbench tab on desktop or mobile (`"preview" | "routes" | "console"`). */
	export function showWorkbenchTab(next) {
		workshopRigsStore.setWorkbenchTab(next);
		if ($phoneWidth) workshopRigsStore.setMobileTab(next);
	}

	/** Opens the new-file prompt (used by `⌘⇧N` on mobile where the desktop file tree is hidden). */
	export function openNewFile() {
		promptNewFileMobile();
	}

	/** Saves & reloads the active rig (`⌘S`). */
	export async function saveCurrent() {
		if (!rig || !session || session.saving) return;
		const res = await workshopRigsStore.saveRig(rig.id);
		if (res.saved) {
			toastDone(
				toastStore,
				res.untrusted
					? `Saved "${rig.name}" · untrusted`
					: `Saved & reloaded "${rig.name}"`,
			);
		} else if (res.conflict) {
			// Conflict banner surfaces Reload / Overwrite cleanly inline.
		} else if (res.error) {
			toastError(toastStore, `Could not save "${rig.name}"`);
		}
	}

	function confirmRevert() {
		if (!rig || !isDirty) return;
		const { id, name } = rig;
		modalStore.trigger(
			confirmModal({
				title: "Revert edits",
				body: `Discard unsaved edits to "${name}"?`,
				buttonTextConfirm: "Revert",
				response: (confirmed) => {
					if (confirmed) workshopRigsStore.revertRig(id);
				},
			}),
		);
	}

	async function handleOverwrite() {
		if (!rig) return;
		const res = await workshopRigsStore.saveRig(rig.id, { overwrite: true });
		if (res.saved) {
			toastDone(toastStore, `Overwrote "${rig.name}"`);
		} else if (res.error) {
			toastError(toastStore, `Could not overwrite "${rig.name}"`);
		}
	}

	async function handleReloadFromProject() {
		if (!rig) return;
		await workshopRigsStore.reloadRig(rig.id);
		toastDone(toastStore, `Reloaded "${rig.name}"`);
	}

	async function handleApproveAndRun() {
		if (!rig) return;
		if (isDirty) {
			const res = await workshopRigsStore.saveRig(rig.id);
			if (!res.saved) return;
		}
		await reviewExtension(app, rig.id);
	}

	async function handleEnableRig() {
		if (!rig) return;
		try {
			await extensionsStore.setEnabled(rig.id, true);
			toastDone(toastStore, `Enabled "${rig.name}"`);
		} catch (err) {
			toastRefusal(toastStore, "Could not enable rig", err);
		}
	}

	async function handleAddToLibrary() {
		if (!rig || addingLibrary) return;
		addingLibrary = true;
		await addInstalledToLibrary(app, rig);
		addingLibrary = false;
	}

	async function handleExport() {
		if (!rig || exporting) return;
		exporting = true;
		try {
			const path = await workshopRigsStore.exportRig(rig.id);
			if (path) toastDone(toastStore, `Exported ${rig.name}`);
		} catch (err) {
			toastRefusal(toastStore, "Could not export rig", err);
		} finally {
			exporting = false;
		}
	}

	function handleDeleteFile(path) {
		if (!rig) return;
		modalStore.trigger(
			confirmModal({
				title: "Delete file",
				body: `Delete "${path}" from ${rig.name}? Save the rig to apply.`,
				buttonTextConfirm: "Delete",
				response: (confirmed) => {
					if (!confirmed) return;
					const res = workshopRigsStore.deleteFile(rig.id, path);
					if (!res.ok) toastError(toastStore, res.error);
				},
			}),
		);
	}

	function promptNewFileMobile() {
		if (!rig) return;
		modalStore.trigger(
			promptModal({
				title: "New file",
				body: "Package path (hooks.lua, routes.lua, lib/*.lua, assets/*):",
				value: "lib/helper.lua",
				buttonTextSubmit: "Create",
				response: (value) => {
					if (typeof value !== "string" || !value.trim()) return;
					const res = workshopRigsStore.createFile(rig.id, value.trim());
					if (!res.ok) toastError(toastStore, res.error);
				},
			}),
		);
	}

	function pickAssetMobile() {
		if (!rig) return;
		const rigId = rig.id;
		pickFile(async (file) => {
			try {
				const res = await importPickedAsset(workshopRigsStore, rigId, file);
				if (res.ok) toastDone(toastStore, `Added ${res.path}`);
				else toastError(toastStore, res.error || "Could not add asset");
			} catch {
				toastError(toastStore, "Could not read asset file");
			}
		});
	}

	function shortFileLabel(path) {
		if (!path) return "";
		const parts = path.split("/");
		return parts.length <= 2 ? path : `…/${parts[parts.length - 1]}`;
	}

	function editorScopeLabel(path, info, ro) {
		if (!path) return "";
		const parts = [info.lang.toUpperCase()];
		if (path === "hooks.lua") parts.push("Hooks VM");
		else if (path === "routes.lua") parts.push("Routes VM");
		else if (path === "manifest.json") parts.push("Manifest");
		else if (info.acKind === "html" || info.acKind === "css" || info.acKind === "js") parts.push("SDK");
		if (ro) parts.push("Read-only");
		return parts.join(" · ");
	}

	function startSplitResize(event) {
		event.preventDefault();
		const rect = splitHostEl?.getBoundingClientRect();
		if (!rect || rect.width <= 0) return;
		dragging = true;
		liveSplit = editorSplit;
		stopDrag?.();
		stopDrag = startResizeDrag({
			axis: "col",
			startX: event.clientX,
			startY: event.clientY,
			onFrame: (clientX) => {
				liveSplit = clampWorkshopSplit((clientX - rect.left) / rect.width);
			},
			onEnd: (clientX) => {
				stopDrag = null;
				const next = clampWorkshopSplit((clientX - rect.left) / rect.width);
				dragging = false;
				liveSplit = null;
				splitArea.set({ split: next });
			},
		});
	}

	function onSplitKeydown(event) {
		const step = event.shiftKey ? 0.1 : 0.03;
		if (event.key === "ArrowLeft") {
			event.preventDefault();
			splitArea.set({ split: clampWorkshopSplit(editorSplit - step) });
		} else if (event.key === "ArrowRight") {
			event.preventDefault();
			splitArea.set({ split: clampWorkshopSplit(editorSplit + step) });
		}
	}

	onDestroy(() => stopDrag?.());
</script>

<div class="rig-workspace flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-surface-50 dark:bg-surface-900" data-testid="workshop-rigs">
	{#if rig}
		<!-- Rigs Header Toolbar -->
		<header class="flex min-h-[2.75rem] flex-none flex-wrap items-center gap-2 border-b border-surface-500/30 px-3 py-1.5 text-xs">
			<div class="flex min-w-0 flex-1 items-center gap-2">
				<h1 class="min-w-0 truncate text-sm font-bold" title="{rig.name} · {rig.packageId}">{rig.name}</h1>
				{#if !$phoneWidth && activeFile}
					<span class="min-w-0 truncate font-mono text-2xs text-dim-60" title={activeFile}>{activeFile}</span>
				{/if}
				{#if rig.development && !$phoneWidth}
					<span class="badge variant-soft flex-none px-1.5 py-0.5 text-3xs" title="Development version">Development</span>
				{/if}
				<span class="inline-flex flex-none items-center gap-1 text-2xs font-semibold">
					<span class="h-2 w-2 rounded-full {rigStatus?.dot}" title={rigStatus?.label} aria-hidden="true"></span>
					<span class:sr-only={$phoneWidth} class="text-dim-70">{rigStatus?.label}</span>
				</span>
				{#if isDirty}
					<span class="flex-none bg-warning-500/25 px-1.5 py-0.5 text-3xs font-semibold tabular-nums text-warning-800 dark:text-warning-400" data-testid="workshop-rig-dirty-badge">
						{dirtyPaths.size} unsaved
					</span>
				{/if}
			</div>

			<div class="flex flex-none items-center gap-1.5">
				{#if isDirty}
					<button
						type="button"
						class="btn btn-sm {neutral}"
						disabled={session?.saving}
						title="Revert unsaved edits"
						aria-label="Revert unsaved edits"
						data-testid="workshop-rig-revert"
						on:click={confirmRevert}
					>
						<RotateCcw size={13} aria-hidden="true" />
						{#if !$phoneWidth}<span class="ml-1">Revert</span>{/if}
					</button>
				{/if}

				{#if !$phoneWidth}
					<button
						type="button"
						class="btn btn-sm {neutral}"
						disabled={addingLibrary}
						title={rig.libraryVersion ? "Update copy in Rig library" : "Add rig to library"}
						data-testid="workshop-rig-add-library"
						on:click={handleAddToLibrary}
					>
						<BookmarkPlus size={13} class="mr-1" aria-hidden="true" />
						{#if addingLibrary}
							{rig.libraryVersion ? "Updating…" : "Adding…"}
						{:else}
							{rig.libraryVersion ? "Update library" : "Add to library"}
						{/if}
					</button>
					<button
						type="button"
						class="btn btn-sm {neutral}"
						disabled={exporting}
						title="Export as .marasi-rig archive"
						data-testid="workshop-rig-export"
						on:click={handleExport}
					>
						<Download size={13} class="mr-1" aria-hidden="true" />
						{exporting ? "Exporting…" : "Export .marasi-rig"}
					</button>
				{/if}

				<button
					type="button"
					class="btn btn-sm {primary}"
					disabled={Boolean(session?.saving || session?.loading || !session)}
					title={rigWillHoldUntrusted ? "Save files without running (⌘S)" : "Save & Reload rig (⌘S)"}
					data-testid="workshop-rig-save"
					on:click={saveCurrent}
				>
					<Save size={13} class="mr-1" aria-hidden="true" />
					{#if session?.saving}
						Saving…
					{:else if $phoneWidth || rigWillHoldUntrusted}
						Save
					{:else}
						Save &amp; Reload
					{/if}
				</button>
			</div>
		</header>

		<RigBanners
			{rig}
			{session}
			{minifiedLocked}
			{activeFile}
			onReloadFromProject={handleReloadFromProject}
			onOverwrite={handleOverwrite}
			onApproveAndRun={handleApproveAndRun}
			onUnlockMinified={() => activeFile && workshopRigsStore.unlockMinified(rig.id, activeFile)}
		/>

		{#if $phoneWidth}
			<!-- Phone Rigs Tabs: Code | Preview | Routes | Console -->
			<div class="flex h-9 flex-none border-b border-surface-500/30 bg-surface-50 text-xs dark:bg-surface-900" role="tablist" aria-label="Rig views" data-testid="workshop-rigs-mobile-tabs">
				{#each MOBILE_TABS as tabItem (tabItem.key)}
					<button
						type="button"
						role="tab"
						id="workshop-rigs-mobile-tab-{tabItem.key}"
						aria-selected={mobileTab === tabItem.key}
						aria-controls={tabItem.key === "code" ? "workshop-rigs-editor-panel" : "workshop-rigs-workbench-panel"}
						tabindex={mobileTab === tabItem.key ? 0 : -1}
						data-testid="workshop-rigs-mobile-tab-{tabItem.key}"
						class="relative flex min-w-0 flex-1 items-center justify-center truncate px-1 font-semibold {mobileTab === tabItem.key ? '' : 'text-dim-60 hover:text-current'}"
						on:click={() => workshopRigsStore.setMobileTab(tabItem.key)}
						on:keydown={(e) => handleTablistKeydown(e, MOBILE_TAB_KEYS, mobileTab, (k) => workshopRigsStore.setMobileTab(k))}
					>
						{tabItem.label}
						{#if mobileTab === tabItem.key}<span class="absolute -bottom-px left-0 right-0 h-0.5 bg-primary-500"></span>{/if}
					</button>
				{/each}
			</div>
		{/if}

		<!-- Main Split (Desktop) / Tabbed Panes (Phone) -->
		<div class="relative flex min-h-0 flex-1 overflow-hidden" bind:this={splitHostEl}>
			<!-- Code Editor Pane -->
			<div
				id="workshop-rigs-editor-panel"
				role={$phoneWidth ? "tabpanel" : undefined}
				aria-labelledby={$phoneWidth ? "workshop-rigs-mobile-tab-code" : undefined}
				class="flex min-h-0 min-w-0 flex-col {$phoneWidth ? (mobileTab === 'code' ? 'flex-1' : 'hidden') : 'flex-none border-r border-surface-500/30'}"
				style={$phoneWidth ? "" : `width: ${(editorSplit * 100).toFixed(2)}%`}
			>
				{#if $phoneWidth && orderedPaths.length}
					<!-- Mobile Horizontal Scrollable Package File Bar inside Code tab -->
					<div
						class="flex h-9 flex-none items-stretch border-b border-surface-500/30 bg-surface-100 dark:bg-surface-800"
						data-testid="workshop-mobile-file-bar"
					>
						<div
							bind:this={mobileFileBarEl}
							class="file-bar-scroll flex min-w-0 flex-1 items-stretch overflow-x-auto overflow-y-hidden overscroll-contain"
							role="tablist"
							aria-label="Rig package files"
						>
							{#each orderedPaths as filePath (filePath)}
								{@const picked = filePath === activeFile}
								{@const fileDirty = dirtyPaths.has(filePath)}
								{@const fileRo = isReadOnlyFile(filePath, session?.readonlyFiles)}
								{@const fileBin = isBinaryFileEntry(session?.files?.[filePath])}
								<button
									type="button"
									role="tab"
									aria-selected={picked}
									tabindex={picked ? 0 : -1}
									title={filePath}
									class="relative flex flex-none items-center gap-1 border-r border-surface-500/20 px-2.5 font-mono text-2xs whitespace-nowrap {picked
										? 'bg-surface-50 font-semibold dark:bg-surface-900'
										: 'text-dim-70 hover:text-current'}"
									on:click={() => workshopRigsStore.selectFile(rig.id, filePath)}
									on:keydown={(e) => handleTablistKeydown(e, orderedPaths, activeFile, (p) => workshopRigsStore.selectFile(rig.id, p))}
								>
									{#if fileRo}
										<Lock size={10} class="flex-none text-dim-50" aria-hidden="true" />
									{:else if fileBin}
										<FileArchive size={10} class="flex-none text-dim-50" aria-hidden="true" />
									{/if}
									<span>{shortFileLabel(filePath)}</span>
									{#if fileDirty}
										<span class="text-primary-500" aria-hidden="true">●</span>
										<span class="sr-only">Unsaved</span>
									{/if}
									{#if picked}
										<span class="absolute bottom-0 left-0 right-0 h-0.5 bg-primary-500"></span>
									{/if}
								</button>
							{/each}
						</div>
						<div class="flex flex-none items-stretch border-l border-surface-500/30">
							<button
								type="button"
								class="inline-flex h-full w-9 items-center justify-center text-dim-70 hover:bg-surface-500/15"
								title="New file"
								aria-label="New file"
								on:click={promptNewFileMobile}
							>
								<Plus size={14} aria-hidden="true" />
							</button>
							<button
								type="button"
								class="inline-flex h-full w-9 items-center justify-center border-l border-surface-500/20 text-dim-70 hover:bg-surface-500/15"
								title="Upload asset"
								aria-label="Upload asset"
								on:click={pickAssetMobile}
							>
								<Upload size={13} aria-hidden="true" />
							</button>
						</div>
					</div>
				{/if}

				{#if session?.loading}
					<div class="flex flex-1 items-center justify-center p-6 text-xs text-dim-60" role="status">
						Loading rig files…
					</div>
				{:else if activeFile && session}
					<!-- Editor Sub-header -->
					<div class="flex min-h-[2rem] flex-none items-center justify-between border-b border-surface-500/20 bg-surface-100 pl-3 pr-1 dark:bg-surface-800">
						<div class="flex min-w-0 items-center gap-2">
							<span class="truncate text-3xs font-bold uppercase tracking-wider text-dim-60">
								{activeIsBinary ? "BINARY ASSET" : editorScopeLabel(activeFile, langInfo, editorReadOnly)}
							</span>
						</div>
						{#if !activeIsBinary}
							<div class="flex flex-none items-stretch self-stretch">
								<button
									type="button"
									class="editor-bar-btn inline-flex h-full w-7 items-center justify-center text-dim-70 hover:bg-primary-500/10 hover:text-current disabled:cursor-not-allowed disabled:text-dim-40"
									title={prettifyTitle}
									aria-label="Prettify file"
									disabled={editorReadOnly || !langInfo.prettifyFormat}
									data-testid="workshop-rig-prettify"
									on:click={prettifyActive}
								>
									<Sparkles size={13} aria-hidden="true" />
								</button>
								<button
									type="button"
									class="editor-bar-btn inline-flex h-full w-7 items-center justify-center hover:bg-primary-500/10 {$lineWrap ? 'text-primary-500' : 'text-dim-70 hover:text-current'}"
									title={wrapTitle}
									aria-label="Wrap lines"
									aria-pressed={$lineWrap}
									data-testid="workshop-rig-wrap"
									on:click={toggleWrap}
								>
									<WrapText size={13} aria-hidden="true" />
								</button>
							</div>
						{/if}
					</div>

					<!-- Editor or Binary Viewer (with horizontal touch swipe between files on phoneWidth) -->
					<div
						class="min-h-0 flex-1 overflow-hidden"
						use:swipePanes={{
							index: activeFileIndex,
							count: Math.max(1, orderedPaths.length),
							enabled: () => $phoneWidth && mobileTab === "code" && orderedPaths.length > 1,
							onChange: (nextIndex) => workshopRigsStore.selectFileByIndex(rig.id, nextIndex),
						}}
					>
						{#if activeIsBinary}
							<RigBinaryViewer
								path={activeFile}
								entry={activeEntry}
								onDelete={handleDeleteFile}
							/>
						{:else}
							<RigCodeEditor
								bind:this={editorRef}
								docId={`${rig.id}:${activeFile}`}
								value={typeof activeEntry === "string" ? activeEntry : ""}
								lang={langInfo.lang}
								acKind={langInfo.acKind}
								vm={langInfo.vm}
								prettifyFormat={langInfo.prettifyFormat}
								wrap={$lineWrap}
								readonly={editorReadOnly}
								on:change={(e) => workshopRigsStore.editFile(rig.id, activeFile, e.detail)}
							/>
						{/if}
					</div>
				{:else}
					<div class="flex flex-1 items-center justify-center p-6 text-xs text-dim-60">
						Select a file from the package tree.
					</div>
				{/if}
			</div>

			{#if !$phoneWidth}
				<!-- Draggable Horizontal Split Handle -->
				<div class="relative w-0 flex-none">
					<div
						role="separator"
						tabindex="0"
						aria-orientation="vertical"
						aria-label="Resize editor and workbench split"
						aria-valuenow={Math.round(editorSplit * 100)}
						aria-valuemin={25}
						aria-valuemax={78}
						class="resize-handle resize-handle-col touch-none absolute inset-y-0 -left-1 z-20 w-2 cursor-col-resize focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
						class:resizing={dragging}
						on:pointerdown={startSplitResize}
						on:keydown={onSplitKeydown}
					></div>
				</div>
			{/if}

			<!-- Workbench Split Pane (Preview | Routes | Console) -->
			<div
				id="workshop-rigs-workbench-panel"
				role={$phoneWidth ? "tabpanel" : undefined}
				aria-labelledby={$phoneWidth && mobileTab !== "code" ? `workshop-rigs-mobile-tab-${mobileTab}` : undefined}
				class="min-h-0 min-w-0 flex-1 {$phoneWidth && mobileTab === 'code' ? 'hidden' : 'flex flex-col'}"
			>
				<RigWorkbenchPane
					bind:this={workbenchRef}
					{rig}
					sessionFiles={session?.files ?? null}
					tab={effectiveWorkbenchTab}
					{previewVisible}
					occluded={previewOccluded}
					onSelectTab={(next) => workshopRigsStore.setWorkbenchTab(next)}
					onApprove={handleApproveAndRun}
					onEnable={handleEnableRig}
				/>
			</div>
		</div>
	{:else}
		<div class="flex flex-1 flex-col items-center justify-center gap-3 overflow-y-auto overscroll-contain p-6 text-center">
			<Hammer size={24} class="text-dim-50" aria-hidden="true" />
			<p class="text-sm font-bold">No rigs yet</p>
			<p class="max-w-sm text-xs text-dim-60">
				Create a rig, promote a Bench snippet, or install a <span class="font-mono">.marasi-rig</span> in Rigging.
			</p>
			<div class="flex flex-wrap justify-center gap-2">
				<button type="button" class="btn btn-sm {primary}" data-testid="workshop-empty-new-rig" on:click={onNewRig}>
					<Plus size={13} class="mr-1" aria-hidden="true" />New Rig
				</button>
				<button type="button" class="btn btn-sm {neutral}" on:click={() => goToRoute("/extensions")}>
					Open Rigging
				</button>
				{#if !$mobile}
					<button
						type="button"
						class="btn btn-sm {neutral}"
						data-testid="workshop-empty-rig-skill"
						on:click={() => modalStore.trigger(rigSkillModal())}
					>
						<Sparkles size={13} class="mr-1" aria-hidden="true" />Install Rig UI Skill…
					</button>
				{/if}
			</div>
		</div>
	{/if}
</div>

<style>
	.file-bar-scroll {
		scrollbar-width: none;
	}
	.file-bar-scroll::-webkit-scrollbar {
		display: none;
	}
	:global(html.mobile) .editor-bar-btn {
		min-width: 2.25rem;
		min-height: 2.25rem;
	}
</style>

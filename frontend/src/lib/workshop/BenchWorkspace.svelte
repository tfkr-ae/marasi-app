<script>
	// Workshop Bench workspace (Variant A — Dockyard Split):
	// - Top toolbar with snippet title, dirty indicator + Save, Run/Stop (scripts)
	//   or Attach/Detach (hooks), Copy to library/project, and Promote to Rig
	// - Pending untrusted hook review banner (zero Lua executed until clicked)
	// - Desktop: draggable Editor | Output & History split (`layoutAreas.workshop_split`)
	// - Phone (`phoneWidth`): `Code | Output | History` tabs
	import { onDestroy } from "svelte";
	import { getModalStore, getToastStore, modeCurrent } from "@skeletonlabs/skeleton";
	import {
		Copy,
		Hammer,
		Play,
		Plug,
		Plus,
		RotateCcw,
		Save,
		Sparkles,
		Square,
		Unplug,
		WrapText,
	} from "lucide-svelte";
	import { toastRefusal } from "../extensions/extensionText.js";
	import { menuDispatcher } from "../keybindings/app.js";
	import { neutralVariant, primaryVariant } from "../launchpad/format.js";
	import { shortcutTooltip } from "../ledger/drawerPresentation.js";
	import { confirmModal } from "../modals.js";
	import { phoneWidth } from "../platform.js";
	import { startResizeDrag } from "../resizeDrag.js";
	import { toastDone, toastError } from "../toasts.js";
	import { lineWrap, paneWrap } from "../../stores.js";
	import { layoutAreas } from "../../stores/workspaceLayoutStore.js";
	import { workshopStore } from "../../stores/workshopStore.js";
	import BenchEditor from "./BenchEditor.svelte";
	import BenchOutputPane from "./BenchOutputPane.svelte";
	import PendingHookBanner from "./PendingHookBanner.svelte";
	import { clampWorkshopSplit, handleTablistKeydown, isSnippetAttached } from "./benchView.js";

	export let onNewSnippet = () => {};
	export let onPromote = () => {};

	const modalStore = getModalStore();
	const toastStore = getToastStore();
	const splitArea = layoutAreas.workshop_split;

	const MOBILE_TABS = [
		{ key: "code", label: "Code" },
		{ key: "output", label: "Output" },
		{ key: "history", label: "History" },
	];
	const MOBILE_TAB_KEYS = MOBILE_TABS.map((t) => t.key);

	let editorRef;
	let splitHostEl;
	let dragging = false;
	let liveSplit = null;
	let stopDrag = null;
	let outputTab = "output";
	let mobileTab = "code"; // "code" | "output" | "history"
	let saving = false;
	let copying = false;
	let promoting = false;

	$: primary = primaryVariant($modeCurrent);
	$: neutral = neutralVariant($modeCurrent);
	$: selected = $workshopStore.selected;
	$: selectedCode = $workshopStore.selectedCode;
	$: dirty = $workshopStore.selectedDirty;
	$: hook = $workshopStore.hook;
	$: activeRun = $workshopStore.activeRun;
	$: isHook = selected?.kind === "hook";
	$: thisHookAttached = isSnippetAttached(selected, hook);
	$: anyHookAttached = hook?.status === "attached";
	$: editorSplit = liveSplit ?? $splitArea.split;
	$: prettifyTitle = shortcutTooltip("Prettify Lua", "workshop.toggle-prettify", $menuDispatcher);
	$: wrapTitle = shortcutTooltip("Wrap lines", "workshop.toggle-word-wrap", $menuDispatcher);

	// Keep the desktop & phone output tab synced cleanly.
	$: effectiveOutputTab = $phoneWidth ? (mobileTab === "history" ? "history" : "output") : outputTab;

	/** Focuses the Bench Lua editor. */
	export function focusEditor() {
		editorRef?.focus();
	}

	/** Prettifies the active Lua snippet as an undoable edit. */
	export async function prettifyActive() {
		if (!selected || !editorRef) return;
		try {
			await editorRef.prettifyLua();
		} catch {
			toastError(toastStore, "Could not prettify Lua");
		}
	}

	/** Toggles line wrapping. */
	export function toggleWrap() {
		paneWrap.toggle();
	}

	/** Saves the currently selected snippet's dirty draft. */
	export async function saveCurrent() {
		if (!selected || !dirty || saving) return;
		saving = true;
		try {
			await workshopStore.saveSnippet(selected.scope, selected.id);
			toastDone(toastStore, `Saved "${selected.name}"`);
		} catch (err) {
			toastRefusal(toastStore, "Could not save snippet", err);
		} finally {
			saving = false;
		}
	}

	function confirmRevert() {
		if (!selected || !dirty) return;
		const { scope, id, name } = selected;
		modalStore.trigger(
			confirmModal({
				title: "Revert changes",
				body: `Discard unsaved changes to "${name}"?`,
				buttonTextConfirm: "Revert",
				response: (confirmed) => {
					if (confirmed) workshopStore.revertDraft(scope, id);
				},
			}),
		);
	}

	/** Runs/stops a script snippet, or attaches/detaches a hook snippet (`⌘↩`). */
	export async function runOrToggleHook() {
		if (!selected) return;
		if (isHook) {
			if (thisHookAttached) await handleDetach();
			else await handleAttach();
		} else {
			if (activeRun) await handleStop();
			else await handleRun();
		}
	}

	async function handleRun() {
		if (!selected) return;
		if ($phoneWidth) mobileTab = "output";
		else outputTab = "output";
		try {
			await workshopStore.runScript({ snippet: selected, code: selectedCode });
		} catch (err) {
			toastRefusal(toastStore, "Script run failed", err);
		}
	}

	async function handleStop() {
		try {
			await workshopStore.stopRun();
		} catch (err) {
			toastRefusal(toastStore, "Could not stop script", err);
		}
	}

	async function handleAttach() {
		if (!selected) return;
		if ($phoneWidth) mobileTab = "output";
		else outputTab = "output";
		try {
			await workshopStore.attachHook({ snippet: selected, code: selectedCode });
			toastDone(toastStore, `Attached "${selected.name}"`);
		} catch (err) {
			toastRefusal(toastStore, "Could not attach hook", err);
		}
	}

	async function handleDetach() {
		try {
			await workshopStore.detachHook();
			toastDone(toastStore, "Detached Bench hook");
		} catch (err) {
			toastRefusal(toastStore, "Could not detach hook", err);
		}
	}

	async function handleTrustPending() {
		try {
			await workshopStore.trustAndAttachPending();
			toastDone(toastStore, `Attached "${hook.snippetName || "Bench hook"}"`);
		} catch (err) {
			toastRefusal(toastStore, "Could not attach hook", err);
		}
	}

	async function handleCopyScope() {
		if (!selected || copying) return;
		const target = selected.scope === "library" ? "project" : "library";
		copying = true;
		try {
			await workshopStore.copySnippet(selected.scope, selected.id, target);
			toastDone(
				toastStore,
				target === "library" ? "Copied to library" : "Copied to project",
			);
		} catch (err) {
			toastRefusal(toastStore, "Could not copy snippet", err);
		} finally {
			copying = false;
		}
	}

	async function handlePromote() {
		if (!selected || promoting) return;
		promoting = true;
		try {
			await onPromote(selected);
		} finally {
			promoting = false;
		}
	}

	function handleLoadSnapshot(runId) {
		if (workshopStore.loadRunSnapshot(runId)) {
			toastDone(toastStore, "Loaded snapshot");
			if ($phoneWidth) mobileTab = "code";
		}
	}

	function handleClearRuns() {
		modalStore.trigger(
			confirmModal({
				title: "Clear run history",
				body: "Clear all recorded script runs for this project?",
				buttonTextConfirm: "Clear",
				response: async (confirmed) => {
					if (!confirmed) return;
					try {
						await workshopStore.clearRuns();
						toastDone(toastStore, "Cleared run history");
					} catch (err) {
						toastRefusal(toastStore, "Could not clear run history", err);
					}
				},
			}),
		);
	}

	function handleClearSessions() {
		modalStore.trigger(
			confirmModal({
				title: "Clear hook history",
				body: "Clear all recorded hook sessions for this project?",
				buttonTextConfirm: "Clear",
				response: async (confirmed) => {
					if (!confirmed) return;
					try {
						await workshopStore.clearHookSessions();
						toastDone(toastStore, "Cleared hook history");
					} catch (err) {
						toastRefusal(toastStore, "Could not clear hook history", err);
					}
				},
			}),
		);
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

<div class="bench-workspace flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-surface-50 dark:bg-surface-900" data-testid="workshop-bench">
	<PendingHookBanner
		{hook}
		busy={$workshopStore.hookBusy}
		onTrustAndAttach={handleTrustPending}
		onDetach={handleDetach}
	/>

	{#if selected}
		<!-- Bench Header Toolbar -->
		<header class="flex min-h-[2.75rem] flex-none flex-wrap items-center gap-2 border-b border-surface-500/30 px-3 py-1.5 text-xs">
			<div class="flex min-w-0 flex-1 items-center gap-2">
				<h1 class="min-w-0 truncate text-sm font-bold" title={selected.name}>{selected.name}</h1>
				<span class="flex-none bg-surface-500/15 px-1.5 py-0.5 font-mono text-3xs font-semibold uppercase text-dim-70">
					{selected.kind}
				</span>
				{#if !$phoneWidth}
					<span class="flex-none bg-surface-500/10 px-1.5 py-0.5 text-3xs text-dim-60">
						{selected.scope === "library" ? "Library" : "Project"}
					</span>
				{/if}
				{#if dirty}
					<span class="flex-none text-2xs font-semibold text-primary-500" title="Unsaved changes" aria-hidden="true">●</span>
					<span class="sr-only">Unsaved changes</span>
				{/if}
			</div>

			<div class="flex flex-none items-center gap-1.5">
				{#if dirty}
					<button
						type="button"
						class="btn btn-sm {neutral}"
						title="Revert unsaved changes"
						aria-label="Revert unsaved changes"
						on:click={confirmRevert}
					>
						<RotateCcw size={13} aria-hidden="true" />
						{#if !$phoneWidth}<span class="ml-1">Revert</span>{/if}
					</button>
					<button
						type="button"
						class="btn btn-sm {neutral}"
						disabled={saving}
						title="Save snippet (⌘S)"
						data-testid="workshop-save-snippet"
						on:click={saveCurrent}
					>
						<Save size={13} aria-hidden="true" />
						<span class="ml-1">{saving ? "Saving…" : "Save"}</span>
					</button>
				{/if}

				{#if isHook}
					{#if thisHookAttached}
						<button
							type="button"
							class="btn btn-sm {neutral}"
							disabled={$workshopStore.hookBusy}
							data-testid="workshop-detach-hook"
							on:click={handleDetach}
						>
							<Unplug size={13} class="mr-1" aria-hidden="true" />
							{$workshopStore.hookBusy ? "Detaching…" : "Detach"}
						</button>
					{:else}
						<button
							type="button"
							class="btn btn-sm {primary}"
							disabled={$workshopStore.hookBusy}
							data-testid="workshop-attach-hook"
							on:click={handleAttach}
						>
							<Plug size={13} class="mr-1" aria-hidden="true" />
							{#if $workshopStore.hookBusy}
								Attaching…
							{:else}
								{anyHookAttached ? "Replace Hook" : "Attach"}
							{/if}
						</button>
					{/if}
				{:else if activeRun}
					<button
						type="button"
						class="btn btn-sm {primary}"
						disabled={$workshopStore.stoppingRun}
						data-testid="workshop-stop-run"
						on:click={handleStop}
					>
						<Square size={12} class="mr-1" aria-hidden="true" />
						{$workshopStore.stoppingRun ? "Stopping…" : "Stop"}
					</button>
				{:else}
					<button
						type="button"
						class="btn btn-sm {primary}"
						data-testid="workshop-run-script"
						on:click={handleRun}
					>
						<Play size={12} class="mr-1" aria-hidden="true" />
						Run
					</button>
				{/if}

				{#if !$phoneWidth}
					<button
						type="button"
						class="btn btn-sm {neutral}"
						disabled={copying}
						title={selected.scope === "library" ? "Copy snippet to this project" : "Copy snippet to library"}
						data-testid="workshop-copy-scope"
						on:click={handleCopyScope}
					>
						<Copy size={13} class="mr-1" aria-hidden="true" />
						{#if copying}
							Copying…
						{:else}
							{selected.scope === "library" ? "Copy to project" : "Copy to library"}
						{/if}
					</button>
					<button
						type="button"
						class="btn btn-sm {neutral}"
						disabled={promoting}
						title="Convert this snippet into an installed project Rig"
						data-testid="workshop-promote-rig"
						on:click={handlePromote}
					>
						<Hammer size={13} class="mr-1" aria-hidden="true" />
						{promoting ? "Promoting…" : "Promote to Rig"}
					</button>
				{/if}
			</div>
		</header>

		{#if $workshopStore.hookError && isHook}
			<div class="max-h-28 flex-none overflow-auto overscroll-contain border-b border-surface-500/30 bg-error-500/15 px-3 py-1.5 font-mono text-2xs whitespace-pre-wrap break-words text-error-600 dark:text-error-400" role="alert">
				{$workshopStore.hookError}
			</div>
		{/if}

		{#if $phoneWidth}
			<!-- Phone Bench Tabs: Code | Output | History -->
			<div class="flex h-9 flex-none border-b border-surface-500/30 bg-surface-50 text-xs dark:bg-surface-900" role="tablist" aria-label="Bench views" data-testid="workshop-mobile-tabs">
				{#each MOBILE_TABS as tabItem (tabItem.key)}
					<button
						type="button"
						role="tab"
						id="workshop-bench-mobile-tab-{tabItem.key}"
						aria-selected={mobileTab === tabItem.key}
						aria-controls={tabItem.key === "code" ? "workshop-bench-editor-panel" : "workshop-bench-output-panel"}
						tabindex={mobileTab === tabItem.key ? 0 : -1}
						class="relative flex flex-1 items-center justify-center font-semibold {mobileTab === tabItem.key ? '' : 'text-dim-60 hover:text-current'}"
						on:click={() => (mobileTab = tabItem.key)}
						on:keydown={(e) => handleTablistKeydown(e, MOBILE_TAB_KEYS, mobileTab, (k) => (mobileTab = k))}
					>
						{tabItem.label}
						{#if mobileTab === tabItem.key}<span class="absolute -bottom-px left-0 right-0 h-0.5 bg-primary-500"></span>{/if}
					</button>
				{/each}
			</div>
		{/if}

		<!-- Main Split (Desktop) / Tabbed Panes (Phone) -->
		<div class="relative flex min-h-0 flex-1 overflow-hidden" bind:this={splitHostEl}>
			<!-- Editor Pane -->
			<div
				id="workshop-bench-editor-panel"
				role={$phoneWidth ? "tabpanel" : undefined}
				aria-labelledby={$phoneWidth ? "workshop-bench-mobile-tab-code" : undefined}
				class="flex min-h-0 min-w-0 flex-col {$phoneWidth ? (mobileTab === 'code' ? 'flex-1' : 'hidden') : 'flex-none border-r border-surface-500/30'}"
				style={$phoneWidth ? "" : `width: ${(editorSplit * 100).toFixed(2)}%`}
			>
				<div class="flex min-h-[2rem] flex-none items-center justify-between border-b border-surface-500/20 bg-surface-100 pl-3 pr-1 dark:bg-surface-800">
					<div class="flex min-w-0 items-center gap-2">
						<span class="text-3xs font-bold uppercase tracking-wider text-dim-60">Lua</span>
						<span class="truncate font-mono text-3xs text-dim-50">
							{isHook ? "Hooks VM · request / response / ws_message / stream_message" : "Routes VM · JSON return"}
						</span>
					</div>
					<div class="flex flex-none items-stretch self-stretch">
						<button
							type="button"
							class="editor-bar-btn inline-flex h-full w-7 items-center justify-center text-dim-70 hover:bg-primary-500/10 hover:text-current"
							title={prettifyTitle}
							aria-label="Prettify Lua"
							data-testid="workshop-prettify"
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
							data-testid="workshop-wrap"
							on:click={toggleWrap}
						>
							<WrapText size={13} aria-hidden="true" />
						</button>
					</div>
				</div>
				<div class="min-h-0 flex-1 overflow-hidden">
					<BenchEditor
						bind:this={editorRef}
						docId={`${selected.scope}:${selected.id}`}
						value={selectedCode}
						vm={isHook ? "hooks" : "routes"}
						wrap={$lineWrap}
						on:change={(e) => workshopStore.setDraft(selected.scope, selected.id, e.detail)}
					/>
				</div>
			</div>

			{#if !$phoneWidth}
				<!-- Draggable Horizontal Split Handle -->
				<div class="relative w-0 flex-none">
					<div
						role="separator"
						tabindex="0"
						aria-orientation="vertical"
						aria-label="Resize editor and output split"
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

			<!-- Output / History Pane -->
			<div
				id="workshop-bench-output-panel"
				role={$phoneWidth ? "tabpanel" : undefined}
				aria-labelledby={$phoneWidth && mobileTab !== "code" ? `workshop-bench-mobile-tab-${mobileTab}` : undefined}
				class="min-h-0 min-w-0 flex-1 {$phoneWidth && mobileTab === 'code' ? 'hidden' : 'flex flex-col'}"
			>
				<BenchOutputPane
					kind={selected.kind}
					tab={effectiveOutputTab}
					runs={$workshopStore.runs}
					activeRun={$workshopStore.activeRun}
					selectedRun={$workshopStore.selectedRun}
					hook={$workshopStore.hook}
					liveFeed={$workshopStore.liveFeed}
					hookSessions={$workshopStore.hookSessions}
					selectedSession={$workshopStore.selectedSession}
					onSelectTab={(next) => (outputTab = next)}
					onSelectRun={(id) => workshopStore.selectRun(id)}
					onLoadSnapshot={handleLoadSnapshot}
					onClearRuns={handleClearRuns}
					onSelectSession={(id) => workshopStore.selectSession(id)}
					onClearSessions={handleClearSessions}
				/>
			</div>
		</div>
	{:else if $workshopStore.loaded}
		<div class="flex flex-1 flex-col items-center justify-center gap-3 overflow-y-auto overscroll-contain p-6 text-center">
			<p class="text-sm font-bold">No snippets yet</p>
			<p class="max-w-sm text-xs text-dim-60">
				Create a script to query traffic or a hook to inspect live requests.
			</p>
			<div class="flex flex-wrap justify-center gap-2">
				<button type="button" class="btn btn-sm {primary}" on:click={() => onNewSnippet("script")}>
					<Plus size={13} class="mr-1" aria-hidden="true" />New Script
				</button>
				<button type="button" class="btn btn-sm {neutral}" on:click={() => onNewSnippet("hook")}>
					<Plus size={13} class="mr-1" aria-hidden="true" />New Hook
				</button>
			</div>
		</div>
	{/if}
</div>

<style>
	:global(html.mobile) .editor-bar-btn {
		min-width: 2.25rem;
		min-height: 2.25rem;
	}
</style>

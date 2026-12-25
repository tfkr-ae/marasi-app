<script>
	// Narrow-mobile (<= 40rem) body of the Ledger drawer: a clean 100%-width
	// Request | Response | Note | Meta tab bar above one unified 120fps
	// GPU-composited (translate3d) horizontal gesture stage driving both the
	// 4-pane carousel and the mutually exclusive left Details and right Actions
	// slide-over sidebars. Vertical scrolling inside CodeMirror editors and
	// inside open sidebars stays native (touch-action: pan-y + axis lock).
	import { createEventDispatcher, onDestroy, onMount } from "svelte";
	import DrawerActionsContent from "./DrawerActionsContent.svelte";
	import DrawerDetailsContent from "./DrawerDetailsContent.svelte";
	import DrawerEditorPane from "./DrawerEditorPane.svelte";
	import IndexCutMark from "./IndexCutMark.svelte";
	import { indexCutLabel } from "./table.js";
	import { Code2, Eye } from "lucide-svelte";
	import { noteIndicator } from "./drawerPresentation.js";
	import {
		SWIPE_PANES,
		SWIPE_PANEL_WIDTH,
		SWIPE_PANE_LABELS,
		applyExternalPane,
		beginGesture,
		cancelGesture,
		computeLivePatch,
		computeTransforms,
		createSwipeState,
		endGesture,
		moveGesture,
		selectPane,
		setSidebars,
	} from "./drawerSwipe.js";
	import { paneWrap, prettify } from "../../stores";
	import { editorSelectionHeld } from "../editorSelection.js";

	// Keeps off-screen slide-over sidebars out of keyboard Tab order.
	function toggleInert(node, value) {
		node.inert = Boolean(value);
		return {
			update(next) {
				node.inert = Boolean(next);
			},
		};
	}

	export let store;
	export let pair;
	export let details = undefined;
	/** What the request and response panes show, their `prettifyAnyway`s, and the raw response (DrawerEditorPane). */
	export let requestShown = undefined;
	export let responseShown = undefined;
	export let onRequestAnyway = () => {};
	export let onResponseAnyway = () => {};
	export let responseText = "";
	export let note = undefined;
	export let noteFor = null;
	export let noteVersion = 0;
	export let noteStatus = "saved";
	export let metadata = null;
	export let syntaxMode = undefined;
	/** The pair's IndexCut: which bodies search reads only in part. */
	export let indexCut = null;
	export let palette = [];
	export let findings = [];
	export let testCases = [];
	/** The Ledger query's marks (DrawerEditorPane's `match`). */
	export let match = null;
	/** By pane, the lane's colour when Prettify hides the query's match there. */
	export let prettifyHidesIn = {};
	export let timing = "";
	export let hasResponse = false;
	export let hasResponseBody = false;
	export let responseMode = "raw";
	export let rawResponseBytes = null;
	export let responseContentType = "";
	export let responseStatusCode = 0;
	export let responseTruncated = false;
	export let canBrowserView = false;
	export let onBrowserView = null;
	export let hasNote = false;
	export let canOpenStream = false;
	/** By pane, whether a line too long to wrap paused wrapping. */
	export let wrapPausedIn = {};
	/** "note" or "metadata" when that pane is active; null for Request or Response. */
	export let pane = null;
	/** Mutually exclusive slide-over sidebar states, mirrored synchronously by LedgerDrawer. */
	export let leftOpen = false;
	export let rightOpen = false;
	/** The open slide's pane ("request", "response", "note" or "metadata"), read by the drawer. */
	export let slide = SWIPE_PANES[0];

	const dispatch = createEventDispatcher();
	const EASE = "250ms cubic-bezier(0.22, 1, 0.36, 1)";

	const initialIdx = pane === "note" ? 2 : pane === "metadata" ? 3 : 0;
	// Non-reactive container so active touch gestures never trigger Svelte
	// component invalidation per frame; reactive UI state below updates only
	// when a gesture settles or a tab/corner/external prop changes.
	const live = {
		state: createSwipeState({ paneIndex: initialIdx, leftOpen, rightOpen }),
		stageWidth: 390,
		panelWidth: SWIPE_PANEL_WIDTH,
	};
	let activeIdx = live.state.paneIndex;
	let uiLeft = live.state.leftOpen;
	let uiRight = live.state.rightOpen;
	let lastExternalPane = pane;
	let lastExternalLeft = leftOpen;
	let lastExternalRight = rightOpen;
	let mounted = false;

	let stageEl;
	let trackEl;
	let leftEl;
	let rightEl;
	let scrimEl;
	let rafId = 0;
	let resizeObserver = null;

	function measureStage() {
		const width = stageEl?.clientWidth || 390;
		live.stageWidth = width;
		live.panelWidth =
			leftEl?.offsetWidth || rightEl?.offsetWidth || Math.min(SWIPE_PANEL_WIDTH, Math.round(width * 0.84));
	}

	function syncUi() {
		const s = live.state;
		if (activeIdx !== s.paneIndex) activeIdx = s.paneIndex;
		if (uiLeft !== s.leftOpen) uiLeft = s.leftOpen;
		if (uiRight !== s.rightOpen) uiRight = s.rightOpen;
	}

	// Mutate DOM styles through parameter helpers so Svelte 4 never wraps
	// `trackEl.style.* = ...` (on `bind:this` vars) in `$$invalidate(...)`.
	function setTransform(el, transition, x) {
		if (!el) return;
		el.style.transition = transition;
		el.style.transform = `translate3d(${x}px, 0, 0)`;
	}

	function setOpacity(el, transition, opacity) {
		if (!el) return;
		el.style.transition = transition;
		el.style.opacity = String(opacity);
	}

	function applyResting(immediate) {
		const s = live.state;
		const resting = computeTransforms(
			s.gesture ? { ...s, gesture: null } : s,
			{ stageWidth: live.stageWidth, panelWidth: live.panelWidth },
		);
		const t = immediate ? "none" : `transform ${EASE}`;
		const o = immediate ? "none" : `opacity ${EASE}`;
		setTransform(trackEl, t, resting.trackX);
		setTransform(leftEl, t, resting.leftX);
		setTransform(rightEl, t, resting.rightX);
		setOpacity(scrimEl, o, resting.scrimOpacity);
	}

	function syncPaneFromIndex(idx) {
		const id = SWIPE_PANES[idx];
		const nextPane = id === "note" ? "note" : id === "metadata" ? "metadata" : null;
		lastExternalPane = nextPane;
		if (nextPane !== pane) dispatch("pane", nextPane);
	}

	function commitSidebars(nextLeft, nextRight) {
		cancelActiveRaf();
		live.state = setSidebars(live.state, { leftOpen: nextLeft, rightOpen: nextRight });
		syncUi();
		applyResting(false);
		if (live.state.leftOpen !== leftOpen || live.state.rightOpen !== rightOpen) {
			dispatch("sidebars", { leftOpen: live.state.leftOpen, rightOpen: live.state.rightOpen });
		}
	}

	const RESPONSE_IDX = SWIPE_PANES.indexOf("response");

	// The Response tab carries Raw | Render: tapping it while it is the open
	// pane flips the mode, so the phone needs no toggle row of its own.
	function onTabTap(idx) {
		if (idx === RESPONSE_IDX && activeIdx === idx && hasResponse) {
			responseMode = responseMode === "render" ? "raw" : "render";
			return;
		}
		onTabPick(idx);
	}

	function tabTitle(tab, idx) {
		if (tab !== "response" || !hasResponse) return undefined;
		const now = responseMode === "render" ? "Rendered preview" : "Raw HTTP";
		const next = responseMode === "render" ? "raw" : "render";
		return activeIdx === idx ? `Response · ${now} (tap to ${next})` : `Response · ${now}`;
	}

	function onTabPick(indexOrId) {
		cancelActiveRaf();
		const next = selectPane(live.state, indexOrId);
		const sidebarsChanged = next.leftOpen !== leftOpen || next.rightOpen !== rightOpen;
		live.state = next;
		syncUi();
		syncPaneFromIndex(next.paneIndex);
		applyResting(false);
		if (sidebarsChanged) {
			dispatch("sidebars", { leftOpen: next.leftOpen, rightOpen: next.rightOpen });
		}
	}

	// Sync sidebar props only when the parent prop actually changed, preventing
	// stale props from snapping back a synchronously settled sidebar gesture.
	function syncExternalSidebars(nextLeft, nextRight) {
		lastExternalLeft = nextLeft;
		lastExternalRight = nextRight;
		if (live.state.gesture) return;
		const normalized = setSidebars(live.state, { leftOpen: nextLeft, rightOpen: nextRight });
		if (normalized.leftOpen === live.state.leftOpen && normalized.rightOpen === live.state.rightOpen) return;
		live.state = normalized;
		syncUi();
		if (mounted) applyResting(false);
	}
	$: if (leftOpen !== lastExternalLeft || rightOpen !== lastExternalRight) {
		syncExternalSidebars(leftOpen, rightOpen);
	}

	// Sync pane prop changed externally (shortcuts ⌘⇧N / ⌘⇧M, row menu actions)
	// and dismiss any open sidebar so the target editor is immediately visible.
	function syncExternalPane(nextPane) {
		lastExternalPane = nextPane;
		const res = applyExternalPane(live.state, nextPane);
		if (!res.changed) return;
		cancelActiveRaf();
		live.state = res.state;
		syncUi();
		if (mounted) applyResting(false);
		if (res.sidebarClosed || leftOpen || rightOpen) {
			dispatch("sidebars", { leftOpen: false, rightOpen: false });
		}
	}
	$: if (pane !== lastExternalPane) syncExternalPane(pane);

	function renderLiveFrame() {
		rafId = 0;
		const patch = computeLivePatch(live.state, { stageWidth: live.stageWidth, panelWidth: live.panelWidth });
		if (!patch) return;
		if (patch.trackX !== undefined) setTransform(trackEl, "none", patch.trackX);
		if (patch.leftX !== undefined) setTransform(leftEl, "none", patch.leftX);
		if (patch.rightX !== undefined) setTransform(rightEl, "none", patch.rightX);
		if (patch.scrimOpacity !== undefined) setOpacity(scrimEl, "none", patch.scrimOpacity);
	}

	function cancelActiveRaf() {
		if (rafId) {
			cancelAnimationFrame(rafId);
			rafId = 0;
		}
	}

	onMount(() => {
		mounted = true;
		measureStage();
		applyResting(true);
		if (typeof ResizeObserver !== "undefined" && stageEl) {
			resizeObserver = new ResizeObserver(() => {
				measureStage();
				if (!live.state.gesture) applyResting(true);
			});
			resizeObserver.observe(stageEl);
		}
	});

	onDestroy(() => {
		cancelActiveRaf();
		resizeObserver?.disconnect();
	});

	function onStageTouchStart(event) {
		if (!stageEl) return;
		// Text selected in an editor keeps the touch, so its handles can move.
		if (event.touches.length !== 1 || editorSelectionHeld(stageEl)) {
			if (live.state.gesture) {
				cancelActiveRaf();
				live.state = cancelGesture(live.state);
				applyResting(false);
			}
			return;
		}
		cancelActiveRaf();
		measureStage();
		const rect = stageEl.getBoundingClientRect();
		const touch = event.touches[0];
		live.state = beginGesture(live.state, {
			x: touch.clientX,
			y: touch.clientY,
			time: performance.now(),
			stageLeft: rect.left,
			stageWidth: rect.width,
		});
	}

	function onStageTouchMove(event) {
		if (event.touches.length !== 1) return;
		// A long press that selected text mid-touch keeps extending it.
		if (live.state.gesture && !live.state.gesture.axis && editorSelectionHeld(stageEl)) {
			onStageTouchCancel();
			return;
		}
		const touch = event.touches[0];
		const step = moveGesture(live.state, {
			x: touch.clientX,
			y: touch.clientY,
			time: performance.now(),
		});
		live.state = step.state;
		if (step.preventDefault) event.preventDefault();
		if (step.active && !rafId) {
			rafId = requestAnimationFrame(renderLiveFrame);
		}
	}

	function onStageTouchEnd() {
		cancelActiveRaf();
		const prevPaneIndex = live.state.paneIndex;
		const { state: next, mode } = endGesture(live.state);
		live.state = next;
		if (!mode) return;

		syncUi();
		if (next.paneIndex !== prevPaneIndex) {
			syncPaneFromIndex(next.paneIndex);
		}
		if (next.leftOpen !== leftOpen || next.rightOpen !== rightOpen) {
			dispatch("sidebars", { leftOpen: next.leftOpen, rightOpen: next.rightOpen });
		}
		applyResting(false);
	}

	function onStageTouchCancel() {
		cancelActiveRaf();
		if (!live.state.gesture) return;
		live.state = cancelGesture(live.state);
		applyResting(false);
	}

	function runAction(actionId) {
		commitSidebars(false, false);
		dispatch("action", actionId);
	}

	$: noteInfo = noteIndicator(noteStatus, hasNote);
	$: slide = SWIPE_PANES[activeIdx];
	$: side = slide === "request" || slide === "response" ? slide : null;

	const slidePane = "relative flex h-full min-h-0 w-full flex-none flex-col overflow-hidden bg-white dark:bg-[#282c34]";
</script>

<!-- Full-width narrow pane bar: Request | Response | Note | Meta (no Copy button) -->
<div
	class="ledger-drawer-mobile-pane-bar flex h-7 flex-none items-stretch border-b border-surface-300-600-token bg-surface-50 dark:bg-surface-900"
	role="tablist"
	aria-label="Drawer panes"
>
	{#each SWIPE_PANES as tab, idx (tab)}
		<button
			type="button"
			role="tab"
			aria-selected={activeIdx === idx}
			data-pane={tab}
			data-status={tab === "note" ? noteStatus : null}
			data-response-mode={tab === "response" && hasResponse ? responseMode : null}
			title={tabTitle(tab, idx)}
			class="relative flex flex-1 items-center justify-center gap-1 border-b-2 text-3xs font-semibold uppercase tracking-wider {activeIdx === idx
				? 'border-primary-500 text-primary-500'
				: 'border-transparent opacity-55'}"
			on:click={() => onTabTap(idx)}
		>
			<span>{SWIPE_PANE_LABELS[tab]}</span>
			{#if tab === "request" || tab === "response"}
				<IndexCutMark label={indexCutLabel(indexCut, tab)} size={11} />
			{/if}
			{#if tab === "response" && hasResponse}
				<span class="ledger-drawer-mobile-response-mode flex-none" aria-hidden="true">
					{#if responseMode === "render"}<Eye size={12} />{:else}<Code2 size={12} />{/if}
				</span>
			{/if}
			{#if tab === "note" && noteInfo.dot}
				<span class="h-1.5 w-1.5 rounded-full {noteInfo.dot}" aria-hidden="true"></span>
			{/if}
		</button>
	{/each}
</div>

<!-- Unified 120fps GPU swipe stage (no competing overflow-x scroll-snap container) -->
<div
	bind:this={stageEl}
	class="ledger-drawer-mobile-stage relative flex min-h-0 flex-1 overflow-hidden"
	style="touch-action: pan-y"
	on:touchstart={onStageTouchStart}
	on:touchmove|nonpassive={onStageTouchMove}
	on:touchend={onStageTouchEnd}
	on:touchcancel={onStageTouchCancel}
>
	<!-- 4-Pane GPU Carousel Track -->
	<div bind:this={trackEl} class="ledger-drawer-mobile-track gpu-layer flex h-full w-full flex-none">
		<div class="ledger-drawer-request {slidePane}" data-pane-side="request">
			<DrawerEditorPane
				kind="request"
				{details}
				shown={requestShown}
				onAnyway={onRequestAnyway}
				{syntaxMode}
				wrap={$paneWrap.request}
				{match}
				on:prettifyhides={(e) => dispatch("prettifyhides", { pane: "request", color: e.detail })}
				on:prettify={() => prettify.set("request", false)}
				on:suspend={(e) => dispatch("requestsuspend", e.detail)}
			/>
		</div>

		<div class="ledger-drawer-response {slidePane}" data-pane-side="response">
			<div class="relative flex min-h-0 flex-1 flex-col">
				<DrawerEditorPane
					kind="response"
					{details}
					shown={responseShown}
					onAnyway={onResponseAnyway}
					{responseText}
					{syntaxMode}
					wrap={$paneWrap.response}
					{match}
					on:prettifyhides={(e) => dispatch("prettifyhides", { pane: "response", color: e.detail })}
					on:prettify={() => prettify.set("response", false)}
					{hasResponse}
					{hasResponseBody}
					{responseMode}
					{rawResponseBytes}
					{responseContentType}
					{responseStatusCode}
					{responseTruncated}
					{canBrowserView}
					{onBrowserView}
					onShowRaw={() => (responseMode = "raw")}
					on:suspend={(e) => dispatch("responsesuspend", e.detail)}
				/>
			</div>
		</div>

		<div class="ledger-drawer-note-pane {slidePane}">
			<DrawerEditorPane
				kind="note"
				{note}
				{noteFor}
				{noteVersion}
				saveNote={store.saveNote}
				on:noteedit
				on:notestatus
			/>
		</div>

		<div class="ledger-drawer-metadata-slide {slidePane}">
			<DrawerEditorPane kind="metadata" {metadata} {match} />
		</div>
	</div>

	<!-- Always-mounted GPU Scrim -->
	<!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
	<div
		bind:this={scrimEl}
		class="ledger-drawer-mobile-scrim sidebar-scrim absolute inset-0 z-20 bg-black/40 {uiLeft || uiRight
			? 'pointer-events-auto'
			: 'pointer-events-none'}"
		style="opacity: 0"
		on:click={() => commitSidebars(false, false)}
	></div>

	<!-- Always-mounted Left Details Sidebar -->
	<aside
		bind:this={leftEl}
		use:toggleInert={!uiLeft}
		class="ledger-drawer-mobile-sidebar ledger-drawer-mobile-left gpu-layer sidebar-contain absolute inset-y-0 left-0 z-30 flex w-[264px] max-w-[84%] flex-col overflow-y-auto overscroll-contain border-r border-surface-300-600-token bg-surface-50 text-2xs shadow-xl dark:bg-surface-900 {uiLeft
			? 'pointer-events-auto'
			: 'pointer-events-none'}"
		style="transform: translate3d(-{SWIPE_PANEL_WIDTH}px, 0, 0)"
		aria-label="Request details"
		aria-hidden={!uiLeft}
	>
		<DrawerDetailsContent
			{pair}
			{timing}
			{palette}
			{note}
			{noteStatus}
			noteActive={activeIdx === 2}
			{findings}
			{testCases}
			{match}
			{side}
			prettifiable={!(side === "response" ? responseShown : requestShown)?.chunked}
			prettifyHides={prettifyHidesIn[side]}
			wrapPaused={wrapPausedIn[side]}
			touch
			on:highlight
			on:openNote={() => onTabPick("note")}
		/>
	</aside>

	<!-- Always-mounted Right Actions Sidebar -->
	<aside
		bind:this={rightEl}
		use:toggleInert={!uiRight}
		class="ledger-drawer-mobile-sidebar ledger-drawer-mobile-right gpu-layer sidebar-contain absolute inset-y-0 right-0 z-30 flex w-[264px] max-w-[84%] flex-col overflow-y-auto overscroll-contain border-l border-surface-300-600-token bg-surface-50 text-2xs shadow-xl dark:bg-surface-900 {uiRight
			? 'pointer-events-auto'
			: 'pointer-events-none'}"
		style="transform: translate3d({SWIPE_PANEL_WIDTH}px, 0, 0)"
		aria-label="Pair actions"
		aria-hidden={!uiRight}
	>
		<DrawerActionsContent {canOpenStream} {hasResponse} touch on:action={(e) => runAction(e.detail)} />
	</aside>
</div>

<style>
	.gpu-layer {
		backface-visibility: hidden;
		-webkit-backface-visibility: hidden;
	}
	.sidebar-contain {
		contain: layout style paint;
	}
</style>

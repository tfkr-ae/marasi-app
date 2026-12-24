<script context="module">
	// The docks' states the iOS app has collapsed already: each starts
	// collapsed there, once, so one the researcher opens stays open.
	const collapsedOnMobile = new WeakSet();
</script>

<script>
	// A side dock, shared by every page's sidebar: drag the edge to any
	// width, and drag it about as narrow as the strip to collapse it. The
	// strip has an expand button, a search button and a vertical label, and a
	// click anywhere else on it expands the dock too. With `peekOnHover`,
	// hovering the strip shows the panel over the page.
	//
	// `state` is a store of { width, collapsed } with `set`; the owner decides
	// how long it lasts. The content starts with a DockHeader, which draws
	// the collapse button this dock hands it (the "dock" context).
	import { onDestroy, onMount, setContext, tick } from "svelte";
	import { PanelLeftOpen, Search } from "lucide-svelte";
	import { DOCK, dragWidth, settleDrag, toggleDock } from "./dock.js";
	import { COMPACT_QUERY, mobileCheck, phoneWidth } from "../platform.js";
	import { beginPager, movePager } from "../paneSwipe.js";
	import { pullCommits, pullMode, pullTransform, pushReveal, pushStyles } from "./dockSwipe.js";
	import { DOCK_STRIP } from "./dock.js";
	import { startResizeDrag } from "../resizeDrag.js";

	export let state;
	export let limits = DOCK;
	/** Shown vertically on the strip. */
	export let stripLabel = "";
	export let expandLabel = "Show sidebar";
	export let searchLabel = "Search";
	export let collapseLabel = "Collapse sidebar";
	/** Focused by the strip's search button after the dock expands. */
	export let searchInput = null;
	export let peekOnHover = false;

	let peeking = false;
	let dragging = false;
	let snapCollapse = false;
	let dragStartWidth = $state.width;
	let resizeWrapEl;
	let dragPreviewEl;
	let stopResizeDrag = null;
	let peekTimer;

	$: collapsed = $state.collapsed;
	$: width = $state.width;
	$: panelWidth = dragging ? dragStartWidth : width;
	$: overlay = collapsed && (peeking || (!!pulling && !widePull)) && !dragging;
	$: if (!peekOnHover) peeking = false;
	// At phone width the open dock covers the page, and the strip stays
	// under it: the page beside keeps its width whether the dock is open or
	// closed, so a swipe sliding the panel away shows the page as it stays.
	$: keepStrip = $phoneWidth;

	function setDock(next) {
		state.set({ ...$state, ...next });
	}

	// A phone has no room for a sidebar: on iOS each dock starts collapsed.
	// Narrow (the iPhone Duo folded) the open dock covers the page, so
	// choosing what it lists (a row marked data-dock-pick) closes it and
	// shows the choice. A tap with Shift or ⌘ picks more and stays.
	let onMobile = false;
	function closeOnPick(event) {
		if (!onMobile || event.shiftKey || event.metaKey || event.ctrlKey) return;
		if (!matchMedia(COMPACT_QUERY).matches) return;
		if (event.target.closest?.("[data-dock-pick]")) collapse();
	}
	mobileCheck.then((isMobile) => {
		onMobile = isMobile;
		if (isMobile) attachTouchStart();
		if (!isMobile || collapsedOnMobile.has(state)) return;
		collapsedOnMobile.add(state);
		setDock({ collapsed: true });
	});

	setContext("dock", {
		collapse: () => collapse(),
		get collapseLabel() {
			return collapseLabel;
		},
	});

	export async function expand(focusSearch = false) {
		setDock({ collapsed: false });
		peeking = false;
		if (focusSearch) {
			await tick();
			searchInput?.focus();
		}
	}
	export function collapse() {
		setDock({ collapsed: true });
		peeking = false;
	}
	export function toggle() {
		peeking = false;
		setDock(toggleDock($state));
	}

	// On a phone a right swipe from the strip opens the dock and a left swipe
	// on it closes it, the panel following the finger (dockSwipe.js). `pull`
	// lets another swipe hand its gesture over: the Launchpad's Request pane
	// does, so a right swipe there opens the dock.
	const SETTLE_MS = 180;
	let pulling = null; // { mode, dx, settle }
	let settleTimer;
	let anchor;
	let stripEl;
	let panelEl;
	// Wider than a phone (unfolded, or a tablet in landscape) the open dock
	// sits beside the page, so a pull pushes the page aside as it opens: the
	// panel slides out from under the strip, which fades, and rests exactly
	// where the opened or collapsed dock draws (pushReveal), so nothing jumps.
	$: widePull = !!pulling && !keepStrip;
	$: reveal = widePull ? pushReveal(pulling.mode, pulling.dx, { strip: DOCK_STRIP, panel: width, settle: pulling.settle }) : null;
	$: wideStyles = reveal ? pushStyles(reveal, "left", DOCK_STRIP, pulling.settle ? SETTLE_MS : 0) : null;
	$: pullStyle = !pulling
		? ""
		: wideStyles
			? wideStyles.panel
			: `transform: ${pullTransform(pulling.mode, pulling.dx, pulling.settle)};${pulling.settle ? ` transition: transform ${SETTLE_MS}ms ease-out;` : ""}`;
	$: stripStyle = wideStyles?.strip ?? "";

	let pullFrame = 0;
	let pendingPull = null;
	function flushPull() {
		pullFrame = 0;
		if (!pendingPull || pulling?.settle) return;
		pulling = pendingPull;
		pendingPull = null;
	}
	function pullMove(gesture) {
		if (!onMobile || dragging || pulling?.settle) return false;
		const mode = pulling?.mode ?? pendingPull?.mode ?? pullMode(gesture, collapsed);
		if (!mode) return false;
		peeking = false;
		if (!pulling) {
			// Apply the very first move synchronously so the panel mounts on the
			// first swipe frame, then coalesce subsequent touchmoves to rAF.
			pulling = { mode, dx: gesture.dx };
			return true;
		}
		pendingPull = { mode, dx: gesture.dx };
		if (!pullFrame) pullFrame = requestAnimationFrame(flushPull);
		return true;
	}
	function pullEnd(gesture) {
		if (pullFrame) {
			cancelAnimationFrame(pullFrame);
			pullFrame = 0;
		}
		if (pendingPull) {
			pulling = pendingPull;
			pendingPull = null;
		}
		if (!pulling || pulling.settle) return;
		const { mode } = pulling;
		const commits = pullCommits(mode, gesture);
		const settle = (mode === "open") === commits ? "open" : "closed";
		pulling = { ...pulling, settle };
		clearTimeout(settleTimer);
		settleTimer = setTimeout(() => {
			if (settle === "open" && collapsed) setDock({ collapsed: false });
			if (settle === "closed" && !collapsed) setDock({ collapsed: true });
			pulling = null;
		}, SETTLE_MS);
	}
	function pullCancel() {
		if (pullFrame) {
			cancelAnimationFrame(pullFrame);
			pullFrame = 0;
		}
		pendingPull = null;
		if (pulling && !pulling.settle) pulling = null;
	}
	/** Hands a swipe to the dock: `move` says whether the dock took it. */
	export const pullHandoff = { move: pullMove, end: pullEnd, cancel: pullCancel };

	let touch = null;
	let activeTouchListeners = false;
	function attachActiveTouch() {
		if (!host || activeTouchListeners) return;
		activeTouchListeners = true;
		host.addEventListener("touchmove", onTouchMove, active);
		host.addEventListener("touchend", onTouchEnd, passive);
		host.addEventListener("touchcancel", onTouchCancel, passive);
	}
	function detachActiveTouch() {
		if (!host || !activeTouchListeners) return;
		activeTouchListeners = false;
		host.removeEventListener("touchmove", onTouchMove, active);
		host.removeEventListener("touchend", onTouchEnd, passive);
		host.removeEventListener("touchcancel", onTouchCancel, passive);
	}
	function onTouchStart(event) {
		touch = null;
		if (!onMobile || event.touches.length !== 1 || pulling) {
			detachActiveTouch();
			return;
		}
		const target = event.target;
		const fromStrip = collapsed && stripEl?.contains(target);
		const fromPanel = !collapsed && panelEl?.contains(target);
		if (!fromStrip && !fromPanel) return;
		const { clientX: x, clientY: y } = event.touches[0];
		touch = beginPager({ x, y, time: performance.now() });
		attachActiveTouch();
	}
	function onTouchMove(event) {
		if (!touch || event.touches.length !== 1) return;
		const { clientX: x, clientY: y } = event.touches[0];
		const step = movePager(touch, { x, y, time: performance.now() });
		touch = step.gesture;
		if (touch.axis === "y") {
			touch = null;
			detachActiveTouch();
			return;
		}
		if (!step.preventDefault) return;
		if (!pullMove(touch)) {
			touch = null;
			detachActiveTouch();
			return;
		}
		if (event.cancelable) event.preventDefault();
	}
	function onTouchEnd() {
		detachActiveTouch();
		if (touch) pullEnd(touch);
		touch = null;
	}
	function onTouchCancel() {
		detachActiveTouch();
		touch = null;
		pullCancel();
	}
	// On the page around the dock: its strip and panel come and go.
	let host;
	let startAttached = false;
	const passive = { passive: true };
	const active = { passive: false };
	function attachTouchStart() {
		if (!host || !onMobile || startAttached) return;
		startAttached = true;
		host.addEventListener("touchstart", onTouchStart, passive);
	}
	onMount(() => {
		host = anchor?.parentElement;
		host?.classList.add("dock-host");
		attachTouchStart();
	});
	onDestroy(() => {
		if (pullFrame) cancelAnimationFrame(pullFrame);
		clearTimeout(settleTimer);
		stopResizeDrag?.();
		detachActiveTouch();
		if (startAttached) {
			startAttached = false;
			host?.removeEventListener("touchstart", onTouchStart, passive);
		}
		if (host && [...host.querySelectorAll(":scope > .lp-dock")].every((el) => el === panelEl)) {
			host.classList.remove("dock-host");
		}
	});

	// A click on the strip's bare surface expands the dock; its own buttons
	// (the strip slot's too) keep their actions.
	function expandFromStrip(event) {
		if (event.target.closest?.("button, a, input, [role='button']")) return;
		expand();
	}

	function peek(on, delay) {
		if (!peekOnHover) return;
		clearTimeout(peekTimer);
		peekTimer = setTimeout(() => (peeking = on), delay);
	}

	function onResizeKeydown(event) {
		const step = event.shiftKey ? 64 : 16;
		if (event.key === "ArrowLeft") {
			event.preventDefault();
			const next = dragWidth(width, -step, limits);
			setDock(settleDrag(next, width, limits));
		} else if (event.key === "ArrowRight") {
			event.preventDefault();
			const next = dragWidth(width, step, limits);
			setDock(settleDrag(next, width, limits));
		} else if (event.key === "Home") {
			event.preventDefault();
			collapse();
		} else if (event.key === "End") {
			event.preventDefault();
			setDock({ collapsed: false, width: limits.max });
		}
	}

	function startDrag(event) {
		// A finger beside the handle can land on it anyway (the browser's
		// touch adjustment): it's a swipe on the page there, not a resize.
		if (event.pointerType === "touch") {
			const box = event.currentTarget.getBoundingClientRect();
			if (event.clientX < box.left || event.clientX > box.right) return;
		}
		event.preventDefault();
		const startX = event.clientX;
		const startWidth = collapsed ? 0 : width;
		let currentWidth = startWidth;
		dragStartWidth = startWidth;
		dragging = true;
		snapCollapse = currentWidth < limits.snap;
		setDock({ collapsed: false });
		stopResizeDrag?.();
		const applyVisual = (next) => {
			const dx = next - startWidth;
			if (resizeWrapEl) resizeWrapEl.style.transform = `translate3d(${dx}px, 0, 0)`;
			if (panelEl) {
				const trim = Math.max(0, startWidth - next);
				panelEl.style.clipPath = trim > 0 ? `inset(0 ${trim}px 0 0)` : "";
			}
			if (dragPreviewEl) {
				if (dx > 0) {
					dragPreviewEl.style.display = "block";
					dragPreviewEl.style.transform = `scaleX(${dx})`;
				} else {
					dragPreviewEl.style.display = "none";
				}
			}
		};
		const clearVisual = () => {
			if (resizeWrapEl) resizeWrapEl.style.transform = "";
			if (panelEl) panelEl.style.clipPath = "";
			if (dragPreviewEl) {
				dragPreviewEl.style.display = "none";
				dragPreviewEl.style.transform = "";
			}
		};
		stopResizeDrag = startResizeDrag({
			axis: "col",
			startX,
			startY: event.clientY,
			onFrame: (clientX) => {
				const next = dragWidth(startWidth, clientX - startX, limits);
				if (next === currentWidth) return;
				currentWidth = next;
				applyVisual(next);
				const shouldSnap = next < limits.snap;
				if (shouldSnap !== snapCollapse) snapCollapse = shouldSnap;
			},
			onEnd: (clientX) => {
				stopResizeDrag = null;
				currentWidth = dragWidth(startWidth, clientX - startX, limits);
				clearVisual();
				dragging = false;
				snapCollapse = false;
				setDock(settleDrag(currentWidth, width, limits));
			},
		});
	}
</script>

<span class="hidden" bind:this={anchor}></span>

{#if (collapsed || keepStrip || widePull) && !dragging}
	<!-- The strip's buttons give keyboard access; the click on its surface is a mouse shortcut. -->
	<!-- svelte-ignore a11y-no-static-element-interactions a11y-click-events-have-key-events a11y-no-noninteractive-element-interactions -->
	<aside
		bind:this={stripEl}
		class="lp-strip z-30 flex w-11 flex-none cursor-pointer flex-col items-center gap-2 border-r border-surface-500/30 bg-surface-50 py-2 hover:bg-surface-100 dark:bg-surface-900 dark:hover:bg-surface-800"
		style={stripStyle}
		title={expandLabel}
		on:click={expandFromStrip}
		on:mouseenter={() => peek(true, 150)}
		on:mouseleave={() => peek(false, 250)}
	>
		<button
			type="button"
			class="btn btn-sm variant-soft px-2"
			title={expandLabel}
			aria-label={expandLabel}
			on:click={() => expand()}
		>
			<PanelLeftOpen size={16} aria-hidden="true" />
		</button>
		<button
			type="button"
			class="btn btn-sm hover:variant-soft px-2"
			title={searchLabel}
			aria-label={searchLabel}
			on:click={() => expand(true)}
		>
			<Search size={16} aria-hidden="true" />
		</button>
		<slot name="strip" />
		<button
			type="button"
			class="mt-2 max-h-[60vh] truncate text-xs font-bold opacity-70 [writing-mode:vertical-rl] hover:opacity-100"
			title={stripLabel}
			on:click={() => expand()}
		>
			{stripLabel}
		</button>
	</aside>
{/if}

{#if !collapsed || dragging || peeking || pulling}
	<!-- The click only watches for a chosen row (closeOnPick); the rows have their own keys. -->
	<!-- svelte-ignore a11y-no-static-element-interactions a11y-click-events-have-key-events a11y-no-noninteractive-element-interactions -->
	<aside
		bind:this={panelEl}
		class:dock-pull={!!pulling}
		class="lp-dock {overlay
			? 'absolute bottom-0 left-11 top-0 z-20 shadow-2xl'
			: 'relative flex-none'} flex flex-col overflow-hidden border-r border-surface-500/30 bg-surface-50 dark:bg-surface-900"
		style="width: {overlay ? width : panelWidth}px; {pullStyle}"
		on:mouseenter={() => clearTimeout(peekTimer)}
		on:mouseleave={() => collapsed && peek(false, 250)}
		on:click={closeOnPick}
	>
		<div class="dock-content flex h-full min-h-0 w-full flex-col">
			<div class="min-h-0 flex-1">
				<slot />
			</div>
		</div>
		{#if dragging && snapCollapse}
			<div class="absolute inset-0 flex items-center justify-center bg-surface-900/70 text-xs text-white">
				Release to collapse
			</div>
		{/if}
	</aside>
{/if}

{#if !collapsed || dragging}
	<!-- The resize handle takes no width: its grab area and highlight sit
	     over the dock's border and the content's edge, so hovering or
	     dragging never moves the layout. During a drag, the handle and a
	     preview band move purely via GPU transforms so neither the dock
	     nor the workspace beside it reflows until release. -->
	<div class="relative w-0 flex-none">
		<div
			bind:this={dragPreviewEl}
			aria-hidden="true"
			class="pointer-events-none absolute inset-y-0 left-0 z-20 hidden w-[1px] origin-left bg-primary-500/10"
		></div>
		<div
			bind:this={resizeWrapEl}
			role="separator"
			tabindex="0"
			aria-orientation="vertical"
			aria-label="Resize sidebar"
			aria-valuenow={width}
			aria-valuemin={limits.snap}
			aria-valuemax={limits.max}
			class="lp-resize resize-handle resize-handle-col absolute inset-y-0 -left-1 z-30 w-2 cursor-col-resize focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
			class:resizing={dragging}
			title="Drag to resize, drag left to collapse"
			on:pointerdown={startDrag}
			on:keydown={onResizeKeydown}
		></div>
	</div>
{/if}

<style>
	/* Resizing never reflows the dock: white-space: nowrap inherits to all
	   descendants in O(1) without universal :not(:has(*)) matching. Row labels
	   already set truncate, and icons keep their size. */
	.dock-content {
		white-space: nowrap;
	}
	.dock-content :global(:where(svg)) {
		flex-shrink: 0;
	}
	/* The mobile layout (html.mobile, lib/platform.js). The selectors are
	   global, as app.css's shared mobile rules are, so they weigh the same
	   against Skeleton's and Tailwind's classes. */
	/* Wide enough for a finger, and all on the dock's side of its edge: the
	   page beside takes swipes at its own edge (the Ledger drawer's rails). */
	:global(html.mobile .lp-resize) {
		width: 1.5rem;
		left: -1.5rem;
	}
	/* The mobile dock's collapse button sits above the widened resize handle,
	   which otherwise covers it at the dock's edge and takes the tap. */
	:global(html.mobile .dock-collapse) {
		position: relative;
		z-index: 40;
	}
	/* Narrow mobile screens: an open sidebar (Dock) covers the page beside it
	   instead of squeezing it to a sliver, and a modal's fixed-width parts
	   fit the screen. */
	@media (max-width: 40rem) {
		:global(html.mobile .dock-host) {
			position: relative;
		}
		:global(html.mobile .lp-dock:not(.absolute)) {
			position: absolute;
			inset: 0 auto 0 0;
			z-index: 35;
			width: 100% !important;
		}
		:global(html.mobile .lp-dock:not(.absolute) > div:first-child) {
			width: 100% !important;
		}
		:global(html.mobile .lp-resize) {
			display: none;
		}
		/* A swipe opening it lays the panel where it opens. */
		:global(html.mobile .lp-dock.dock-pull) {
			left: 0;
			z-index: 35;
			width: 100% !important;
		}
	}
	/* The dock strip's expand and search buttons are big enough to tap,
	   on every page and width on mobile. */
	:global(html.mobile .lp-strip > .btn) {
		width: 2.25rem;
		height: 2.25rem;
		padding: 0;
		justify-content: center;
	}
	:global(html.mobile .lp-strip > .btn > svg) {
		width: 18px;
		height: 18px;
	}
</style>

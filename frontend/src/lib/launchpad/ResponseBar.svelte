<script>
	// The Response pane's bar, always one line: status, length and response
	// time, then Raw | Render, Prettify and Wrap lines, Send to CyberChef and
	// Browser view. What
	// doesn't fit at the pane's width and the text size moves into a popover
	// behind a ⋯ button (responseBar.js).
	import { onDestroy } from "svelte";
	import { getToastStore } from "@skeletonlabs/skeleton";
	import { CookingPot, Globe, MoreHorizontal } from "lucide-svelte";
	import { chefShown } from "../platform.js";
	import { openPageSheet } from "../overlayIsolation.js";
	import { observeSize } from "../observeSize.js";
	import PaneToggles from "../components/PaneToggles.svelte";
	import ResponseModeToggle from "../render/ResponseModeToggle.svelte";
	import SendToChefButton from "../tools/cyberchef/SendToChefButton.svelte";
	import { sendPaneToChef } from "../tools/cyberchef/sendAction.js";
	import { RESPONSE_TIME_HINT, statusClass } from "./format.js";
	import { hiddenBarParts } from "./responseBar.js";

	/** The response's details, or null for none yet. */
	export let response = null;
	export let time = "";
	/** "raw" or "render", or "hex", which the pane's foot picks. */
	export let mode = "raw";
	/** ("raw" or "render") => {} */
	export let onMode = () => {};
	/** Whether there is a text to show, so Raw | Render, Prettify and Wrap lines apply. */
	export let hasMode = false;
	/** Whether wrapping is on but a line is too long to wrap. */
	export let wrapPaused = false;
	/** Whether Prettify can change the text (PaneToggles). */
	export let prettifiable = true;
	/** Whether an entry is selected, so Browser view shows. */
	export let hasEntry = false;
	/** Why Browser view is off, or null. */
	export let browserViewOff = null;
	export let onBrowserView = () => {};

	const BROWSER_HINT = "Copy the URL that shows this response in a browser that uses Marasi's proxy";
	const toastStore = getToastStore();

	// A reply that isn't HTTP has no status.
	$: status = response?.StatusCode || "—";
	$: has = {
		browser: hasEntry,
		chef: !!response && mode !== "render" && $chefShown,
		length: !!response,
		mode: hasMode,
		time: !!time,
		toggles: hasMode,
	};

	// Natural widths, from the invisible ruler: observed by a single shared
	// ResizeObserver (no Svelte 4 hidden iframes).
	let barWidth = 0;
	let switchWidth = 0;
	let statusWidth = 0;
	let rulers = { browser: 0, chef: 0, length: 0, mode: 0, time: 0, toggles: 0 };
	let gap = 0;
	let menuWidth = 0;

	function observeRulers(container) {
		const children = [...container.querySelectorAll("[data-ruler]")];
		function applyWidth(el, width) {
			const key = el.dataset.ruler;
			if (key === "gap") {
				if (width !== gap) gap = width;
			} else if (key === "menu") {
				if (width !== menuWidth) menuWidth = width;
			} else if (key === "status") {
				if (width !== statusWidth) statusWidth = width;
			} else if (key && rulers[key] !== width) {
				rulers = { ...rulers, [key]: width };
			}
		}
		for (const el of children) applyWidth(el, el.offsetWidth);
		if (typeof ResizeObserver === "undefined") return {};
		const observer = new ResizeObserver((entries) => {
			let nextRulers = null;
			for (const entry of entries) {
				const el = entry.target;
				const size = Array.isArray(entry.borderBoxSize) ? entry.borderBoxSize[0] : entry.borderBoxSize;
				const width = size ? size.inlineSize : el.offsetWidth;
				const key = el.dataset.ruler;
				if (key === "gap") {
					if (width !== gap) gap = width;
				} else if (key === "menu") {
					if (width !== menuWidth) menuWidth = width;
				} else if (key === "status") {
					if (width !== statusWidth) statusWidth = width;
				} else if (key && (nextRulers ?? rulers)[key] !== width) {
					nextRulers = { ...(nextRulers ?? rulers), [key]: width };
				}
			}
			if (nextRulers) rulers = nextRulers;
		});
		for (const el of children) {
			try {
				observer.observe(el, { box: "border-box" });
			} catch {
				observer.observe(el);
			}
		}
		return { destroy: () => observer.disconnect() };
	}

	$: hidden = barWidth
		? hiddenBarParts({
				available: barWidth - 2 * gap,
				// The switch sits flush with the pane's edge (-ml-3), then mr-2.
				base: (switchWidth ? switchWidth - gap / 3 : 0) + (response ? statusWidth : 0),
				gap,
				// ⋯ sits flush with the pane's edge, over the bar's padding.
				menu: menuWidth - gap,
				widths: Object.fromEntries(Object.entries(rulers).filter(([part]) => has[part])),
			})
		: [];
	$: shows = (part) => has[part] && !hidden.includes(part);

	let open = false;
	let menuEl;
	// The room under the bar, so a tall popover scrolls rather than running past the pane.
	let room = 0;
	function toggle() {
		const pane = menuEl.closest("section");
		room = pane ? pane.getBoundingClientRect().bottom - menuEl.getBoundingClientRect().bottom : 0;
		open = !open;
	}
	$: if (!hidden.length) open = false;
	$: response, (open = false);
	// While open, Android's Back closes the popover before it goes back a
	// page (closeTopOverlay).
	let releaseSheet = null;
	$: if (open && !releaseSheet) releaseSheet = openPageSheet(() => (open = false));
	$: if (!open && releaseSheet) {
		releaseSheet();
		releaseSheet = null;
	}
	const closePopover = (event) => {
		if (!menuEl?.contains(event.target)) open = false;
	};
	let listeningPopover = false;
	$: if (typeof window !== "undefined") {
		if (open && !listeningPopover) {
			listeningPopover = true;
			window.addEventListener("pointerdown", closePopover, true);
		} else if (!open && listeningPopover) {
			listeningPopover = false;
			window.removeEventListener("pointerdown", closePopover, true);
		}
	}
	onDestroy(() => {
		releaseSheet?.();
		if (listeningPopover && typeof window !== "undefined") {
			listeningPopover = false;
			window.removeEventListener("pointerdown", closePopover, true);
		}
	});
	function onKeydown(event) {
		if (event.key !== "Escape" || !open) return;
		event.stopPropagation();
		open = false;
		menuEl?.querySelector("button")?.focus();
	}
	function run(action) {
		action();
		open = false;
	}
</script>

<div
	class="lp-pane-bar relative flex h-7 flex-none items-center justify-between gap-3 border-b border-surface-500/30 bg-surface-50 px-3 text-xs dark:bg-surface-900"
	use:observeSize={{ onWidth: (w) => (barWidth = w) }}
>
	<div class="lp-bar-ruler" aria-hidden="true" inert use:observeRulers>
		<span data-ruler="gap" class="w-3"></span>
		<span data-ruler="menu" class="lp-bar-more"></span>
		<span data-ruler="status" class="font-bold">{response ? status : ""}</span>
		<span data-ruler="length" class="font-bold">&nbsp;· {response?.Length ?? ""} B</span>
		<span data-ruler="time" class="font-bold tabular-nums">&nbsp;· {time}</span>
		<span data-ruler="mode"><ResponseModeToggle /></span>
		<span data-ruler="toggles"><PaneToggles side="response" context="launchpad" {prettifiable} /></span>
		<span data-ruler="chef" class="w-3"></span>
		<span data-ruler="browser" class="gap-1"><Globe size={12} class="flex-none" /> <span>Browser view</span></span>
	</div>
	<span class="flex flex-none items-center self-stretch whitespace-nowrap font-bold">
		<span class="lp-side-switch -ml-3 mr-2 flex self-stretch" use:observeSize={{ box: "border-box", onWidth: (w) => (switchWidth = w) }}><slot name="switch" /></span>
		{#if response}
			<span class="lp-response-status"
				><span class={statusClass(response.StatusCode)}>{status}</span>{#if shows("length")}<span class="lp-response-length"
						>&nbsp;· {response.Length} B</span
					>{/if}{#if shows("time")}<span class="lp-response-time tabular-nums" title={RESPONSE_TIME_HINT}>&nbsp;· {time}</span
					>{/if}</span
			>
		{/if}
	</span>
	<span class="flex flex-none items-center gap-3 self-stretch">
		{#if shows("mode")}<ResponseModeToggle {mode} actionId="launchpad.toggle-render" on:change={(event) => onMode(event.detail)} />{/if}
		{#if shows("toggles")}<PaneToggles side="response" context="launchpad" {prettifiable} {wrapPaused} disabled={mode !== "raw"} />{/if}
		{#if shows("chef")}<SendToChefButton />{/if}
		{#if shows("browser")}
			<button
				type="button"
				class="lp-browser-view flex items-center gap-1 whitespace-nowrap opacity-60 hover:opacity-100 disabled:opacity-30"
				title={browserViewOff ?? BROWSER_HINT}
				disabled={!!browserViewOff}
				on:click={onBrowserView}
			>
				<Globe size={12} aria-hidden="true" class="flex-none" /> <span>Browser view</span>
			</button>
		{/if}
		{#if hidden.length}
			<!-- svelte-ignore a11y-no-static-element-interactions -->
			<div class="lp-bar-menu flex self-stretch" bind:this={menuEl} on:keydown={onKeydown}>
				<button
					type="button"
					class="lp-bar-more flex items-center justify-center {open ? 'bg-primary-500/20 text-primary-500' : 'text-dim-70 hover:bg-surface-500/15'}"
					title="More"
					aria-label="More about the response"
					aria-haspopup="true"
					aria-expanded={open}
					on:click={toggle}><MoreHorizontal size={15} aria-hidden="true" /></button
				>
				{#if open}
					<div
						class="lp-bar-popover absolute right-0 top-full z-50 overscroll-contain border border-surface-500/30 bg-surface-50 py-1 shadow-xl dark:bg-surface-800"
						style:max-height={room ? `${room}px` : null}
						role="dialog"
						aria-label="More about the response"
					>
						{#if hidden.includes("length")}
							<div class="lp-bar-row"><span class="text-dim-60">Length</span><span class="font-bold tabular-nums">{response.Length} B</span></div>
						{/if}
						{#if hidden.includes("time")}
							<div class="lp-bar-row" title={RESPONSE_TIME_HINT}>
								<span class="text-dim-60">Response time</span><span class="font-bold tabular-nums">{time}</span>
							</div>
						{/if}
						{#if hidden.includes("mode")}
							<div class="lp-bar-row"><span class="text-dim-60">View</span><ResponseModeToggle {mode} actionId="launchpad.toggle-render" on:change={(event) => onMode(event.detail)} /></div>
						{/if}
						{#if hidden.includes("toggles")}
							<div class="lp-bar-row">
								<span class="text-dim-60">Text</span>
								<span class="flex h-7"><PaneToggles side="response" context="launchpad" {prettifiable} {wrapPaused} disabled={mode !== "raw"} /></span>
							</div>
						{/if}
						{#if (hidden.includes("length") || hidden.includes("time") || hidden.includes("mode")) && (hidden.includes("chef") || hidden.includes("browser"))}
							<div class="my-1 border-t border-surface-500/30"></div>
						{/if}
						{#if hidden.includes("chef")}
							<button
								type="button"
								class="lp-bar-row lp-bar-action"
								on:mousedown|preventDefault
								on:click={(event) => {
									const pane = event.currentTarget.closest("[data-chef-pane]");
									run(() => sendPaneToChef(pane, toastStore));
								}}><CookingPot size={14} aria-hidden="true" class="flex-none opacity-70" />Send to CyberChef</button
							>
						{/if}
						{#if hidden.includes("browser")}
							<button
								type="button"
								class="lp-bar-row lp-bar-action"
								title={browserViewOff ?? BROWSER_HINT}
								disabled={!!browserViewOff}
								on:click={() => run(onBrowserView)}><Globe size={14} aria-hidden="true" class="flex-none opacity-70" />Browser view</button
							>
						{/if}
					</div>
				{/if}
			</div>
		{/if}
	</span>
</div>

<style>
	.lp-bar-ruler {
		position: absolute;
		left: 0;
		top: 0;
		width: 0;
		height: 0;
		overflow: hidden;
		visibility: hidden;
		pointer-events: none;
	}
	.lp-bar-ruler > span {
		position: absolute;
		display: flex;
		white-space: nowrap;
	}
	.lp-bar-more {
		width: 1.75rem;
	}
	.lp-bar-menu {
		margin-right: -0.75rem;
	}
	.lp-bar-popover {
		min-width: min(12rem, 100%);
		max-width: 100%;
		overflow-y: auto;
	}
	.lp-bar-row {
		display: flex;
		width: 100%;
		/* At a large text size a row's value drops under its label. */
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.25rem 1rem;
		padding: 0.375rem 0.75rem;
		white-space: nowrap;
	}
	.lp-bar-action {
		flex-wrap: nowrap;
		justify-content: flex-start;
		gap: 0.5rem;
	}
	.lp-bar-action:hover:not(:disabled) {
		background: rgb(var(--color-surface-500) / 0.15);
	}
	.lp-bar-action:disabled {
		opacity: 0.4;
	}
	/* Big enough to tap, as the dock's ⋯ menu is. */
	:global(html.mobile) .lp-bar-more {
		width: 2.25rem;
	}
	:global(html.mobile) .lp-bar-row {
		padding: 0.75rem 1rem;
		font-size: 0.875rem;
	}
</style>

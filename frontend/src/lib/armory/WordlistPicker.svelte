<script>
	// Square-edged searchable wordlist picker.
	// Renders as a viewport-clamped fixed popover on desktop (`sheet = false`) so
	// it never clips inside overflow containers, or as a square bottom sheet on
	// phone-width mobile screens (`sheet = true`), positioned above the bottom
	// bar and soft keyboard. Shows file sizes from GET /wordlist metadata, a
	// refresh action, and an inline 20-entry preview.
	import { createEventDispatcher, onDestroy, onMount } from "svelte";
	import { Check, Eye, RefreshCw, RotateCcw, Search, X } from "lucide-svelte";
	import { armoryStore } from "../../stores/armoryStore";
	import { pageSheet } from "../overlayIsolation.js";
	import { formatWordlistSize } from "./wordlistAssignment.js";

	export let wordlists = [];
	export let selected = "";
	export let defaultLabel = "";
	export let allowClear = false;
	export let clearLabel = "Clear selection";
	export let title = "Select wordlist";
	export let sheet = false;
	/** Anchor element used to compute fixed viewport-clamped coordinates on desktop. */
	export let anchorEl = null;
	/** Optional override for refreshing wordlists (defaults to armoryStore.loadWordlists). */
	export let onRefresh = () => armoryStore.loadWordlists();
	/** Optional override for previewing entries (defaults to armoryStore.previewWordlist). */
	export let onPreview = (name, limit) => armoryStore.previewWordlist(name, limit);

	const POPOVER_WIDTH = 288;
	const POPOVER_EST_HEIGHT = 310;
	const VIEWPORT_PAD = 8;
	const popoverId = Symbol("armory-wordlist-popover");

	const dispatch = createEventDispatcher();
	let query = "";
	let dialogEl;
	let inputEl;
	let previousFocus = null;
	let popoverStyle = "";
	let refreshing = false;
	let previewName = null;
	let previewEntries = [];
	let previewLoading = false;
	let previewError = "";
	let previewRequest = 0;

	$: q = query.trim().toLowerCase();
	$: filtered = (wordlists || []).filter((w) => !q || w.Name.toLowerCase().includes(q));
	$: if (!sheet && anchorEl) updatePosition();

	function updatePosition() {
		if (sheet || !anchorEl || typeof window === "undefined") return;
		const rect = anchorEl.getBoundingClientRect();
		const width = Math.min(POPOVER_WIDTH, Math.max(220, window.innerWidth - VIEWPORT_PAD * 2));
		// Prefer right-aligned to the trigger (fits right-hand inspector cleanly), clamped to viewport.
		const preferredLeft = rect.right - width;
		const left = Math.max(VIEWPORT_PAD, Math.min(preferredLeft, window.innerWidth - width - VIEWPORT_PAD));
		const spaceBelow = window.innerHeight - rect.bottom - VIEWPORT_PAD;
		const spaceAbove = rect.top - VIEWPORT_PAD;
		let top;
		if (spaceBelow >= POPOVER_EST_HEIGHT || spaceBelow >= spaceAbove) {
			top = Math.min(rect.bottom + 4, Math.max(VIEWPORT_PAD, window.innerHeight - POPOVER_EST_HEIGHT - VIEWPORT_PAD));
		} else {
			top = Math.max(VIEWPORT_PAD, rect.top - Math.min(POPOVER_EST_HEIGHT, spaceAbove) - 4);
		}
		popoverStyle = `left:${left}px;top:${top}px;width:${width}px;`;
	}

	onMount(() => {
		previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		if (sheet) {
			dialogEl?.focus?.({ preventScroll: true });
		} else {
			updatePosition();
			inputEl?.focus?.();
			if (typeof window !== "undefined") {
				window.dispatchEvent(new CustomEvent("armory-popover-open", { detail: popoverId }));
			}
		}
	});

	onDestroy(() => {
		if (
			sheet &&
			previousFocus?.isConnected &&
			(!document.activeElement ||
				document.activeElement === document.body ||
				dialogEl?.contains(document.activeElement))
		) {
			previousFocus.focus({ preventScroll: true });
		}
	});

	function pick(name) {
		dispatch("select", name);
	}

	function close(returnFocus = true) {
		dispatch("close", { returnFocus });
	}

	async function refreshWordlists() {
		if (refreshing) return;
		refreshing = true;
		try {
			await onRefresh();
		} catch (err) {
			console.error("Refreshing wordlists failed:", err);
		} finally {
			refreshing = false;
		}
	}

	async function togglePreview(name) {
		if (previewName === name) {
			previewName = null;
			previewEntries = [];
			previewError = "";
			previewLoading = false;
			return;
		}
		const req = ++previewRequest;
		previewName = name;
		previewEntries = [];
		previewError = "";
		previewLoading = true;
		try {
			const entries = await onPreview(name, 20);
			if (req !== previewRequest) return;
			previewEntries = Array.isArray(entries) ? entries : [];
		} catch (err) {
			if (req !== previewRequest) return;
			previewError = String(err?.message ?? err ?? "Failed to load preview");
		} finally {
			if (req === previewRequest) previewLoading = false;
		}
	}

	function handleWindowKeydown(event) {
		if (event.key !== "Escape") return;
		event.preventDefault();
		event.stopPropagation();
		if (query && document.activeElement === inputEl) {
			query = "";
			return;
		}
		close(true);
	}

	function handleOtherPopoverOpen(event) {
		if (!sheet && event.detail !== popoverId) {
			close(false);
		}
	}

	function handleWindowResize() {
		if (!sheet) updatePosition();
	}
</script>

<svelte:window
	on:keydown|capture={handleWindowKeydown}
	on:resize={handleWindowResize}
	on:armory-popover-open={handleOtherPopoverOpen}
/>

<div class={sheet ? "armory-sheet-layer fixed inset-x-0 z-[60] flex items-end" : "contents"}>
	{#if sheet}
		<!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
		<div
			class="absolute inset-0 bg-black/45"
			data-sheet-backdrop
			data-testid="wordlist-picker-backdrop"
			on:click={() => close(true)}
		></div>
	{/if}
	<!-- svelte-ignore a11y-click-events-have-key-events a11y-no-noninteractive-element-interactions -->
	<div
		bind:this={dialogEl}
		role="dialog"
		aria-modal={sheet ? "true" : undefined}
		aria-label={title}
		tabindex="-1"
		data-armory-popover={sheet ? undefined : ""}
		data-testid="wordlist-picker"
		use:pageSheet={() => close(false)}
		class={sheet
			? "armory-sheet relative flex w-full flex-col overscroll-contain border-t border-surface-500/40 bg-surface-50 shadow-2xl focus:outline-none dark:bg-surface-800"
			: "fixed z-50 overscroll-contain border border-surface-500/40 bg-surface-50 shadow-xl dark:bg-surface-800"}
		style={sheet ? undefined : popoverStyle}
		on:click|stopPropagation
	>
		{#if sheet}
			<div class="flex flex-none items-center justify-between gap-2 border-b border-surface-500/25 px-3 py-2 text-xs font-bold">
				<span class="min-w-0 truncate">{title}</span>
				<div class="flex flex-none items-center gap-1">
					<button
						type="button"
						data-testid="wordlist-picker-refresh"
						class="p-1 text-dim-70 hover:bg-surface-200 hover:text-surface-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500 disabled:text-dim-40 dark:hover:bg-surface-700 dark:hover:text-surface-50"
						aria-label="Refresh wordlists"
						title="Refresh wordlists"
						disabled={refreshing}
						on:click={refreshWordlists}
					>
						<RefreshCw size={13} class={refreshing ? "animate-spin" : ""} aria-hidden="true" />
					</button>
					<button
						type="button"
						class="p-1 text-dim-70 hover:bg-surface-200 hover:text-surface-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500 dark:hover:bg-surface-700 dark:hover:text-surface-50"
						aria-label="Close wordlist picker"
						on:click={() => close(true)}
					>
						<X size={14} aria-hidden="true" />
					</button>
				</div>
			</div>
		{/if}

		<div class="flex flex-none items-center gap-1.5 border-b border-surface-500/20 {sheet ? 'px-3 py-2' : 'p-1.5'}">
			<div class="wordlist-search field-box flex min-w-0 flex-1 items-center gap-1.5 px-2 dark:border dark:border-surface-500/35 dark:bg-surface-900 {sheet ? 'h-8' : 'h-7'}">
				<Search size={sheet ? 13 : 12} class="flex-none text-dim-55" aria-hidden="true" />
				<input
					bind:this={inputEl}
					bind:value={query}
					type="text"
					name="armory-wordlist-filter"
					aria-label="Filter wordlists"
					data-testid="wordlist-picker-search"
					autocomplete="off"
					autocorrect="off"
					autocapitalize="off"
					spellcheck="false"
					placeholder="Filter wordlists…"
					class="min-w-0 w-full border-0 bg-transparent p-0 text-xs outline-none ring-0 focus:ring-0"
				/>
				{#if query}
					<button
						type="button"
						aria-label="Clear filter"
						class="flex-none text-dim-55 hover:text-surface-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500 dark:hover:text-surface-50"
						on:click={() => (query = "")}
					>
						<X size={sheet ? 12 : 11} aria-hidden="true" />
					</button>
				{/if}
			</div>
			{#if !sheet}
				<button
					type="button"
					data-testid="wordlist-picker-refresh"
					class="flex-none p-1 text-dim-65 hover:bg-surface-200 hover:text-surface-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500 disabled:text-dim-40 dark:hover:bg-surface-700 dark:hover:text-surface-50"
					aria-label="Refresh wordlists"
					title="Refresh wordlists"
					disabled={refreshing}
					on:click={refreshWordlists}
				>
					<RefreshCw size={12} class={refreshing ? "animate-spin" : ""} aria-hidden="true" />
				</button>
			{/if}
		</div>

		{#if defaultLabel || allowClear}
			<div class="flex-none border-b border-surface-500/20 p-1">
				<button
					type="button"
					data-testid="wordlist-picker-clear"
					class="flex w-full items-center gap-1.5 text-left text-xs hover:bg-surface-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-primary-500 dark:hover:bg-surface-700 {sheet ? 'px-2.5 py-2' : 'px-2 py-1'}"
					on:click={() => pick("")}
				>
					<RotateCcw size={12} class="flex-none text-dim-60" aria-hidden="true" />
					<span class="min-w-0 truncate">{defaultLabel ? `Use default (${defaultLabel})` : clearLabel}</span>
				</button>
			</div>
		{/if}

		<div class="overflow-y-auto overscroll-contain p-1 {sheet ? 'min-h-0 flex-1 pb-4' : 'max-h-60'}">
			{#if filtered.length === 0}
				<p class="text-center text-xs text-dim-60 {sheet ? 'px-3 py-4' : 'px-2 py-3'}">
					{(wordlists || []).length === 0 ? "No wordlists available." : "No matching wordlists."}
				</p>
			{:else}
				{#each filtered as wl (wl.Name)}
					<div>
						<div class="flex items-center gap-1 hover:bg-surface-200 dark:hover:bg-surface-700 {sheet ? 'px-2 py-1.5' : 'px-1.5 py-1'}">
							<button
								type="button"
								aria-pressed={selected === wl.Name}
								data-testid="wordlist-option-{wl.Name}"
								class="flex min-w-0 flex-1 items-center text-left text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-primary-500 {sheet ? 'gap-2' : 'gap-1.5'}"
								on:click={() => pick(wl.Name)}
							>
								<span class="flex-none text-primary-500 {sheet ? 'w-3.5' : 'w-3'}" aria-hidden="true">
									{#if selected === wl.Name}<Check size={sheet ? 13 : 12} aria-hidden="true" />{/if}
								</span>
								<span class="min-w-0 flex-1 truncate font-mono">{wl.Name}</span>
								<span class="flex-none font-mono text-2xs tabular-nums text-dim-55">
									{formatWordlistSize(wl.Size)}
								</span>
							</button>
							<button
								type="button"
								data-testid="wordlist-preview-{wl.Name}"
								class="text-dim-65 hover:bg-surface-300/60 hover:text-surface-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500 dark:hover:bg-surface-600 dark:hover:text-surface-50 {sheet ? 'p-1.5' : 'p-1'} {previewName === wl.Name
									? 'bg-surface-300/50 text-primary-600 dark:bg-surface-600 dark:text-primary-400'
									: ''}"
								aria-label="Preview {wl.Name}"
								aria-expanded={previewName === wl.Name}
								title="Preview first 20 entries of {wl.Name}"
								on:click={() => togglePreview(wl.Name)}
							>
								<Eye size={sheet ? 13 : 12} aria-hidden="true" />
							</button>
						</div>
						{#if previewName === wl.Name}
							<div
								data-testid="wordlist-preview-body"
								aria-live="polite"
								class="overflow-y-auto overscroll-contain border border-surface-500/25 bg-surface-100 font-mono text-2xs dark:bg-surface-900 {sheet ? 'mx-2 mb-1.5 max-h-40 px-2 py-1.5' : 'mx-1.5 mb-1 max-h-36 px-2 py-1'}"
							>
								{#if previewLoading}
									<p class="text-dim-60">Loading preview…</p>
								{:else if previewError}
									<p class="text-error-500">{previewError}</p>
								{:else if previewEntries.length === 0}
									<p class="text-dim-60">This wordlist is empty.</p>
								{:else}
									<ol class="list-decimal space-y-0.5 pl-5">
										{#each previewEntries as entry}
											<li class="truncate">
												{#if entry === ""}
													<span class="text-dim-50">(empty line)</span>
												{:else}
													{entry}
												{/if}
											</li>
										{/each}
									</ol>
								{/if}
							</div>
						{/if}
					</div>
				{/each}
			{/if}
		</div>
	</div>
</div>

<style>
	.wordlist-search:focus-within {
		box-shadow: inset 0 -2px 0 rgb(var(--color-primary-500));
	}
	.armory-sheet-layer {
		top: var(--keyboard-scroll, 0px);
		bottom: max(var(--bottom-bar-height, 0px), var(--keyboard-height, 0px));
	}
	.armory-sheet {
		max-height: min(72vh, 100%);
		padding-left: var(--safe-left, 0px);
		padding-right: var(--safe-right, 0px);
		padding-bottom: max(0px, var(--safe-bottom, 0px) - var(--keyboard-height, 0px) - var(--keyboard-scroll, 0px));
	}
	:global(html.mobile.has-bottom-bar:not(.has-mobile-fullscreen)) .armory-sheet {
		padding-bottom: 0;
	}
</style>

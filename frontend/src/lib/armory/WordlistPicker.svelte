<script>
	// Square-edged searchable wordlist picker.
	// Renders as a viewport-clamped fixed popover on desktop (`sheet = false`) so
	// it never clips inside overflow containers, or as a square bottom sheet on
	// narrow/phone screens (`sheet = true`). Shows file sizes from GET /wordlist
	// metadata, a refresh action, and an inline 20-entry preview.
	import { createEventDispatcher, onMount } from "svelte";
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

	const dispatch = createEventDispatcher();
	let query = "";
	let inputEl;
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
		if (!sheet) {
			updatePosition();
			inputEl?.focus?.();
		}
	});

	function pick(name) {
		dispatch("select", name);
	}

	function close() {
		dispatch("close");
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
		close();
	}

	function handleWindowResize() {
		if (!sheet) updatePosition();
	}
</script>

<svelte:window on:keydown|capture={handleWindowKeydown} on:resize={handleWindowResize} />

{#if sheet}
	<!-- Square bottom sheet for narrow/phone screens -->
	<div class="fixed inset-0 z-[850] flex items-end">
		<!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
		<div
			class="absolute inset-0 bg-black/45"
			data-sheet-backdrop
			data-testid="wordlist-picker-backdrop"
			on:click={close}
		></div>
		<!-- svelte-ignore a11y-click-events-have-key-events a11y-no-noninteractive-element-interactions -->
		<div
			role="dialog"
			aria-modal="true"
			aria-label={title}
			data-testid="wordlist-picker"
			use:pageSheet={close}
			class="armory-sheet relative flex max-h-[72vh] w-full flex-col border-t border-surface-500/40 bg-surface-50 shadow-2xl dark:bg-surface-800"
			style="padding-bottom: var(--safe-bottom, 0px);"
			on:click|stopPropagation
		>
			<div class="flex items-center justify-between gap-2 border-b border-surface-500/25 px-3 py-2 text-xs font-bold">
				<span class="truncate">{title}</span>
				<div class="flex items-center gap-1">
					<button
						type="button"
						data-testid="wordlist-picker-refresh"
						class="p-1 text-dim-70 hover:bg-surface-200 hover:text-surface-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500 disabled:text-dim-40 dark:hover:bg-surface-700 dark:hover:text-surface-50"
						aria-label="Refresh wordlists"
						title="Refresh wordlists"
						disabled={refreshing}
						on:click={refreshWordlists}
					>
						<RefreshCw size={13} class={refreshing ? "animate-spin" : ""} />
					</button>
					<button
						type="button"
						class="p-1 text-dim-70 hover:bg-surface-200 hover:text-surface-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500 dark:hover:bg-surface-700 dark:hover:text-surface-50"
						aria-label="Close wordlist picker"
						on:click={close}
					>
						<X size={14} />
					</button>
				</div>
			</div>

			<div class="flex items-center gap-1.5 border-b border-surface-500/20 px-3 py-2">
				<Search size={13} class="flex-none text-dim-55" />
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
					class="w-full border-0 bg-transparent p-0 text-xs outline-none ring-0 focus:ring-0"
				/>
				{#if query}
					<button
						type="button"
						aria-label="Clear filter"
						class="flex-none text-dim-55 hover:text-surface-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500 dark:hover:text-surface-50"
						on:click={() => (query = "")}
					>
						<X size={12} />
					</button>
				{/if}
			</div>

			{#if defaultLabel || allowClear}
				<div class="border-b border-surface-500/20 p-1">
					<button
						type="button"
						data-testid="wordlist-picker-clear"
						class="flex w-full items-center gap-1.5 px-2.5 py-2 text-left text-xs hover:bg-surface-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-primary-500 dark:hover:bg-surface-700"
						on:click={() => pick("")}
					>
						<RotateCcw size={12} class="flex-none text-dim-60" />
						<span class="truncate">{defaultLabel ? `Use default (${defaultLabel})` : clearLabel}</span>
					</button>
				</div>
			{/if}

			<div class="min-h-0 flex-1 overflow-y-auto p-1 pb-4">
				{#if filtered.length === 0}
					<p class="px-3 py-4 text-center text-xs text-dim-60">
						{(wordlists || []).length === 0 ? "No wordlists available." : "No matching wordlists."}
					</p>
				{:else}
					{#each filtered as wl (wl.Name)}
						<div>
							<div class="flex items-center gap-1 px-2 py-1.5 hover:bg-surface-200 dark:hover:bg-surface-700">
								<button
									type="button"
									data-testid="wordlist-option-{wl.Name}"
									class="flex min-w-0 flex-1 items-center gap-2 text-left text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-primary-500"
									on:click={() => pick(wl.Name)}
								>
									<span class="w-3.5 flex-none text-primary-500">
										{#if selected === wl.Name}<Check size={13} />{/if}
									</span>
									<span class="min-w-0 flex-1 truncate font-mono">{wl.Name}</span>
									<span class="flex-none font-mono text-2xs tabular-nums text-dim-55">
										{formatWordlistSize(wl.Size)}
									</span>
								</button>
								<button
									type="button"
									data-testid="wordlist-preview-{wl.Name}"
									class="p-1.5 text-dim-65 hover:bg-surface-300/60 hover:text-surface-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500 dark:hover:bg-surface-600 dark:hover:text-surface-50 {previewName === wl.Name
										? 'bg-surface-300/50 text-primary-600 dark:bg-surface-600 dark:text-primary-400'
										: ''}"
									aria-label="Preview {wl.Name}"
									aria-expanded={previewName === wl.Name}
									title="Preview first 20 entries of {wl.Name}"
									on:click={() => togglePreview(wl.Name)}
								>
									<Eye size={13} />
								</button>
							</div>
							{#if previewName === wl.Name}
								<div
									data-testid="wordlist-preview-body"
									class="mx-2 mb-1.5 max-h-40 overflow-y-auto border border-surface-500/25 bg-surface-100 px-2 py-1.5 font-mono text-2xs dark:bg-surface-900"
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
{:else}
	<!-- Square viewport-clamped desktop popover -->
	<!-- svelte-ignore a11y-click-events-have-key-events a11y-no-noninteractive-element-interactions -->
	<div
		role="dialog"
		aria-label={title}
		data-testid="wordlist-picker"
		use:pageSheet={close}
		class="fixed z-50 border border-surface-500/40 bg-surface-50 shadow-xl dark:bg-surface-800"
		style={popoverStyle}
		on:click|stopPropagation
	>
		<div class="flex items-center gap-1.5 border-b border-surface-500/20 px-2 py-1.5">
			<Search size={12} class="flex-none text-dim-55" />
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
				class="w-full border-0 bg-transparent p-0 text-xs outline-none ring-0 focus:ring-0"
			/>
			{#if query}
				<button
					type="button"
					aria-label="Clear filter"
					class="flex-none text-dim-55 hover:text-surface-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500 dark:hover:text-surface-50"
					on:click={() => (query = "")}
				>
					<X size={11} />
				</button>
			{/if}
			<button
				type="button"
				data-testid="wordlist-picker-refresh"
				class="flex-none p-0.5 text-dim-65 hover:bg-surface-200 hover:text-surface-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500 disabled:text-dim-40 dark:hover:bg-surface-700 dark:hover:text-surface-50"
				aria-label="Refresh wordlists"
				title="Refresh wordlists"
				disabled={refreshing}
				on:click={refreshWordlists}
			>
				<RefreshCw size={12} class={refreshing ? "animate-spin" : ""} />
			</button>
		</div>

		{#if defaultLabel || allowClear}
			<div class="border-b border-surface-500/20 p-1">
				<button
					type="button"
					data-testid="wordlist-picker-clear"
					class="flex w-full items-center gap-1.5 px-2 py-1 text-left text-xs hover:bg-surface-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-primary-500 dark:hover:bg-surface-700"
					on:click={() => pick("")}
				>
					<RotateCcw size={12} class="flex-none text-dim-60" />
					<span class="truncate">{defaultLabel ? `Use default (${defaultLabel})` : clearLabel}</span>
				</button>
			</div>
		{/if}

		<div class="max-h-60 overflow-y-auto p-1">
			{#if filtered.length === 0}
				<p class="px-2 py-3 text-center text-xs text-dim-60">
					{(wordlists || []).length === 0 ? "No wordlists available." : "No matching wordlists."}
				</p>
			{:else}
				{#each filtered as wl (wl.Name)}
					<div>
						<div class="flex items-center gap-1 px-1.5 py-1 hover:bg-surface-200 dark:hover:bg-surface-700">
							<button
								type="button"
								data-testid="wordlist-option-{wl.Name}"
								class="flex min-w-0 flex-1 items-center gap-1.5 text-left text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-primary-500"
								on:click={() => pick(wl.Name)}
							>
								<span class="w-3 flex-none text-primary-500">
									{#if selected === wl.Name}<Check size={12} />{/if}
								</span>
								<span class="min-w-0 flex-1 truncate font-mono">{wl.Name}</span>
								<span class="flex-none font-mono text-2xs tabular-nums text-dim-55">
									{formatWordlistSize(wl.Size)}
								</span>
							</button>
							<button
								type="button"
								data-testid="wordlist-preview-{wl.Name}"
								class="p-1 text-dim-65 hover:bg-surface-300/60 hover:text-surface-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500 dark:hover:bg-surface-600 dark:hover:text-surface-50 {previewName === wl.Name
									? 'bg-surface-300/50 text-primary-600 dark:bg-surface-600 dark:text-primary-400'
									: ''}"
								aria-label="Preview {wl.Name}"
								aria-expanded={previewName === wl.Name}
								title="Preview first 20 entries of {wl.Name}"
								on:click={() => togglePreview(wl.Name)}
							>
								<Eye size={12} />
							</button>
						</div>
						{#if previewName === wl.Name}
							<div
								data-testid="wordlist-preview-body"
								class="mx-1.5 mb-1 max-h-36 overflow-y-auto border border-surface-500/25 bg-surface-100 px-2 py-1 font-mono text-2xs dark:bg-surface-900"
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
{/if}

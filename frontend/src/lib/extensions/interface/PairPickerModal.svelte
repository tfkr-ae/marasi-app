<script>
	// Native Pair Picker modal for `marasi.ui.pick_pairs(options)`.
	// Reuses createTrafficListStore and the InsertPanel row presentation while
	// keeping the exact Marasi TrafficSummary records so selected items resolve
	// as exact `Marasi.PairSummary[]` values via `toSummary`.
	import { onDestroy, onMount, tick } from "svelte";
	import { getModalStore, modeCurrent } from "@skeletonlabs/skeleton";
	import { Check, Search, X } from "lucide-svelte";
	import { highlightPalette } from "../../../stores/highlightsStore.js";
	import { createTrafficListStore } from "../../../stores/createTrafficListStore.js";
	import { TRAFFIC_LIST_LIMIT } from "../../../stores/toolTrafficApi.js";
	import { queryErrorOf, toRow } from "../../../stores/trafficApi.js";
	import { METHOD_CLASS, neutralVariant, primaryVariant, statusClass } from "../../launchpad/format.js";
	import { formatSize, rowHighlight } from "../../ledger/table.js";
	import { mobile } from "../../platform.js";
	import { service } from "../../service/index.js";
	import { toSummary } from "./shapes.js";

	export const parent = undefined;

	const modalStore = getModalStore();

	$: meta = $modalStore[0]?.meta ?? {};
	$: title = meta.title || "Pick a pair";
	$: multiple = Boolean(meta.multiple);
	$: primary = primaryVariant($modeCurrent);
	$: neutral = neutralVariant($modeCurrent);

	// Keep the exact raw TrafficSummary by ID so selection resolves as exact Marasi.PairSummary.
	const rawById = new Map();
	const pickerApi = {
		bind: () => service.bind?.(),
		async readList(q) {
			const params = { direction: "forward", limit: TRAFFIC_LIST_LIMIT };
			if (q) params.q = q;
			try {
				const page = await service.get("/traffic", params);
				const rawItems = [...(page.items ?? [])].reverse();
				const items = rawItems.map((raw) => {
					rawById.set(raw.id, raw);
					return toRow(raw);
				});
				return { Items: items, QueryError: null };
			} catch (err) {
				const queryError = queryErrorOf(err);
				if (queryError) return { Items: [], QueryError: queryError };
				throw err;
			}
		},
	};

	const list = createTrafficListStore(pickerApi, { settleMs: 180, maxWaitMs: 600 });
	let query = $modalStore[0]?.meta?.query ?? "";
	let queryInput;
	let listEl;
	// Map<id, PairSummary> preserves selection order and survives query refinements.
	let selected = new Map();
	let answered = false;

	if (query) list.setQuery(query);
	const stopList = list.start();
	const stopEvents = ["traffic.request", "traffic.response", "traffic.changed"].map((name) =>
		service.on(name, list.onTraffic),
	);

	onMount(async () => {
		if (!$mobile) {
			await tick();
			queryInput?.focus();
		}
	});

	onDestroy(() => {
		stopList();
		for (const stop of stopEvents) stop();
	});

	function finish(result) {
		if (answered) return;
		answered = true;
		$modalStore[0]?.response?.(result);
		modalStore.close();
	}

	function summaryOf(pair) {
		const raw = rawById.get(pair.ID);
		return raw ? toSummary(raw) : null;
	}

	function togglePair(pair) {
		const summary = summaryOf(pair);
		if (!summary) return;
		if (!multiple) {
			finish([summary]);
			return;
		}
		const next = new Map(selected);
		if (next.has(pair.ID)) next.delete(pair.ID);
		else next.set(pair.ID, summary);
		selected = next;
	}

	function confirmSelection() {
		if (!selected.size) return;
		finish([...selected.values()]);
	}

	function onSearchKeydown(event) {
		if (event.key === "ArrowDown") {
			const first = listEl?.querySelector("[role=option]");
			if (first) {
				event.preventDefault();
				first.focus();
			}
		}
	}

	function onRowKeydown(pair, event) {
		if (event.key === "ArrowDown") {
			const next = event.currentTarget.nextElementSibling;
			if (next?.getAttribute("role") === "option") {
				event.preventDefault();
				next.focus();
			}
		} else if (event.key === "ArrowUp") {
			event.preventDefault();
			const prev = event.currentTarget.previousElementSibling;
			if (prev?.getAttribute("role") === "option") prev.focus();
			else queryInput?.focus();
		} else if (event.key === "Enter") {
			event.preventDefault();
			if (multiple && selected.size > 0 && event.metaKey) confirmSelection();
			else togglePair(pair);
		} else if (event.key === " " && multiple) {
			event.preventDefault();
			togglePair(pair);
		}
	}
</script>

{#if $modalStore[0]}
	<div
		class="card flex max-h-[85vh] w-[38rem] max-w-[95vw] flex-col overflow-hidden rounded-none border border-surface-300-600-token bg-surface-50-900-token text-xs text-surface-900-50-token shadow-2xl"
		data-testid="rig-pair-picker"
	>
		<header class="flex-none space-y-2 border-b border-surface-500/30 p-3">
			<div class="flex items-center gap-2">
				<h2 class="min-w-0 flex-1 truncate text-sm font-bold" data-testid="rig-pair-picker-title">{title}</h2>
				<span class="shrink-0 text-2xs opacity-60">{multiple ? "Select one or more pairs" : "Click a pair to pick"}</span>
				<button
					type="button"
					class="p-1 opacity-70 hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
					title="Cancel"
					aria-label="Close pair picker"
					on:click={() => finish(null)}
				>
					<X size={15} aria-hidden="true" />
				</button>
			</div>
			<div class="input-group input-group-divider h-8 grid-cols-[auto_1fr]">
				<div class="input-group-shim px-2"><Search size={13} aria-hidden="true" /></div>
				<input
					bind:this={queryInput}
					type="search"
					name="pair-query"
					class="font-mono text-xs"
					placeholder={'Query, e.g. host = "api"…'}
					aria-label="Filter pairs by query"
					data-testid="rig-pair-picker-query"
					spellcheck="false"
					autocomplete="off"
					bind:value={query}
					on:input={() => list.setQuery(query)}
					on:keydown={onSearchKeydown}
				/>
			</div>
			{#if $list.error}
				<p class="text-2xs text-error-500" role="alert" data-testid="rig-pair-picker-error">{$list.error}</p>
			{/if}
		</header>

		<ul
			bind:this={listEl}
			class="min-h-[12rem] flex-1 overflow-y-auto overscroll-contain"
			role="listbox"
			aria-label="Traffic pairs"
			aria-multiselectable={multiple}
			data-testid="rig-pair-picker-rows"
		>
			{#each $list.pairs as pair (pair.ID)}
				{@const color = rowHighlight(pair, $highlightPalette)}
				{@const isSelected = selected.has(pair.ID)}
				<li
					class="flex cursor-pointer items-center gap-2 border-b border-surface-500/10 py-1.5 pl-3 pr-3 hover:bg-surface-200/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-500 dark:hover:bg-surface-700/60 {isSelected
						? 'bg-primary-500/15'
						: ''}"
					style={color ? `box-shadow: inset 3px 0 0 ${color}; background-color: ${color}22;` : ""}
					role="option"
					aria-selected={isSelected}
					tabindex="0"
					data-testid="rig-pair-picker-row"
					data-pair-id={pair.ID}
					on:click={() => togglePair(pair)}
					on:keydown={(event) => onRowKeydown(pair, event)}
				>
					{#if multiple}
						<span
							class="flex h-4 w-4 shrink-0 items-center justify-center border {isSelected
								? 'border-primary-500 bg-primary-500 text-on-primary-token'
								: 'border-surface-400 dark:border-surface-500'}"
							aria-hidden="true"
						>
							{#if isSelected}<Check size={11} />{/if}
						</span>
					{/if}
					<div class="min-w-0 flex-1">
						<div class="flex items-center gap-2 font-mono">
							<span class="w-7 shrink-0 text-right tabular-nums opacity-50">{pair.Number}</span>
							<span class="shrink-0 font-semibold {METHOD_CLASS[pair.Method] ?? ''}">{pair.Method}</span>
							<span class="min-w-0 flex-1 truncate" title={pair.Path}>{pair.Path}</span>
						</div>
						<div class="flex items-center gap-2 pl-9 text-2xs">
							<span class="min-w-0 flex-1 truncate opacity-60">{pair.Host}</span>
							<span class="shrink-0 font-mono tabular-nums opacity-60">{formatSize(pair.Length)}</span>
							<span class="w-7 shrink-0 text-right font-mono font-semibold tabular-nums {statusClass(pair.StatusCode)}"
								>{pair.StatusCode > 0 ? pair.StatusCode : "…"}</span
							>
						</div>
					</div>
				</li>
			{:else}
				<li class="px-3 py-6 text-center opacity-60" role="status" aria-live="polite" data-testid="rig-pair-picker-empty">
					{$list.loading ? "Loading…" : "No matching traffic pairs"}
				</li>
			{/each}
		</ul>

		<footer class="flex flex-none items-center justify-between gap-2 border-t border-surface-500/30 bg-surface-100-800-token px-3 py-2">
			<span class="text-2xs opacity-70 tabular-nums" data-testid="rig-pair-picker-count">
				{#if multiple}
					{selected.size} selected
					{#if selected.size > 0}
						<button
							type="button"
							class="ml-2 underline hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
							on:click={() => (selected = new Map())}
						>
							Clear
						</button>
					{/if}
				{:else}
					{$list.pairs.length} {$list.pairs.length === 1 ? "pair" : "pairs"}
				{/if}
			</span>
			<div class="flex items-center gap-2">
				<button
					type="button"
					class="btn btn-sm rounded-none {neutral} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
					data-testid="rig-pair-picker-cancel"
					on:click={() => finish(null)}
				>
					Cancel
				</button>
				{#if multiple}
					<button
						type="button"
						class="btn btn-sm rounded-none {primary} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
						disabled={selected.size === 0}
						data-testid="rig-pair-picker-confirm"
						on:click={confirmSelection}
					>
						{selected.size ? `Select ${selected.size} ${selected.size === 1 ? "Pair" : "Pairs"}` : "Select Pairs"}
					</button>
				{/if}
			</div>
		</footer>
	</div>
{/if}

<script>
	// The Ledger's sitemap dock, in the Launchpad tree's style: one scroll
	// container, open origins sticky at the top, each level showing its
	// busiest children with "Show more". Choosing a node narrows the query;
	// the eye-off button leaves it out. Rows come from the sitemap store
	// (sitemapRows); this component only renders.
	import { createEventDispatcher, onDestroy } from "svelte";
	import { getToastStore, SlideToggle } from "@skeletonlabs/skeleton";
	import { Check, ChevronDown, ChevronsDownUp, ChevronsUpDown, CircleAlert, Compass } from "lucide-svelte";
	import { hasQueryTerm } from "../ledgerQueryFields.js";
	import { policyLabel } from "../compass/scopeRules.js";
	import { toastError } from "../toasts.js";
	import { scopeStore } from "../../stores/scopeStore.js";
	import { textScale } from "../../stores/textSizeStore.js";
	import { observeSize } from "../observeSize.js";
	import { isSitemapExcluded } from "./sitemap.js";
	import { createScopeMatcher } from "./sitemapScope.js";
	import { hostCountLabel, sitemapRows, sitemapScope, STEP, visibleLevelsOf } from "../../stores/sitemapStore";
	import DockHeader from "../dock/DockHeader.svelte";
	import SitemapRow from "./SitemapRow.svelte";

	export let store;
	/** The node the query narrows to, or null. */
	export let activeNode = null;
	/** The query's text: the eye button shows which nodes it leaves out. */
	export let queryText = "";
	/** The find box, focused by the dock strip's search button. */
	export let findInput = null;

	const dispatch = createEventDispatcher();
	const toastStore = getToastStore();
	const POLICIES = ["in", "out"].map((policy) => [policy, policyLabel(policy)]);
	const policyDot = (policy) => (policy === "in" ? "bg-success-500" : "bg-surface-400");

	let find = "";
	// The switch keeps its own state, so a refused write redraws it from the
	// service's.
	let switchDraws = 0;
	let policyOpen = false;
	let policyMenuEl;

	$: state = $store;
	$: scopeState = $scopeStore;
	$: if (!scopeState.loaded || !scopeState.enabled) policyOpen = false;
	$: scope = sitemapScope(state);
	$: querying = !!state.context.query;
	$: inScopeFilter = hasQueryTerm(queryText, "in_scope = true");

	// Only recompile scope regex matchers when scope rules/policy/loaded
	// actually change — never on Compass testUrl or filter edits.
	let matcherKey = null;
	let scopeMatcher = null;
	$: {
		const nextRules = scopeState.rules;
		const nextLoaded = scopeState.loaded;
		const nextEnabled = scopeState.enabled;
		const nextPolicy = scopeState.defaultPolicy;
		if (
			!matcherKey ||
			matcherKey.rules !== nextRules ||
			matcherKey.loaded !== nextLoaded ||
			matcherKey.enabled !== nextEnabled ||
			matcherKey.policy !== nextPolicy
		) {
			matcherKey = { rules: nextRules, loaded: nextLoaded, enabled: nextEnabled, policy: nextPolicy };
			scopeMatcher = nextLoaded ? createScopeMatcher(scopeState) : null;
		}
	}

	$: scopeTests = {
		isPartial: (node) => scopeState.enabled && Boolean(scopeMatcher?.hasIncludedDescendant(node)),
		isIncluded: scopeMatcher
			? (node) =>
					scopeMatcher.hasUnsupportedRules && scopeState.enabled && scopeState.defaultPolicy === "out"
						? node.InScope !== false
						: scopeMatcher.matchesIncludeRule(node)
			: undefined,
		hasIncludedDescendant: scopeMatcher ? (node) => scopeMatcher.hasIncludedDescendant(node) : undefined,
	};
	$: rows = sitemapRows(state, find, scopeTests);
	// Expand all opens the hosts first, then everything below them.
	$: hostsClosed = rows.some((row) => row.kind === "node" && row.depth === 0 && row.node.HasChildren && !row.open);

	// Virtualize large sitemaps so Dock resize, expand/collapse, and live
	// flushes stay O(visible rows) instead of rendering thousands of DOM nodes.
	const VIRTUAL_THRESHOLD = 60;
	const OVERSCAN = 6;
	let scrollerEl;
	let viewportHeight = 600;
	let scrollTop = 0;
	let scrollFrame = 0;

	function onScrollerScroll() {
		if (scrollFrame) return;
		scrollFrame = requestAnimationFrame(() => {
			scrollFrame = 0;
			if (scrollerEl) scrollTop = scrollerEl.scrollTop;
		});
	}

	$: scale = $textScale || 1;
	$: originPx = Math.round(25 * scale);
	$: itemPx = Math.round(21 * scale);
	$: virtualized = rows.length > VIRTUAL_THRESHOLD;
	$: offsets = (() => {
		if (!virtualized) return null;
		const out = new Int32Array(rows.length + 1);
		let y = 0;
		for (let i = 0; i < rows.length; i++) {
			out[i] = y;
			const r = rows[i];
			y += r.kind === "node" && r.depth === 0 ? originPx : itemPx;
		}
		out[rows.length] = y;
		return out;
	})();

	function findOffsetIndex(arr, target) {
		let lo = 0;
		let hi = arr.length - 1;
		while (lo < hi) {
			const mid = (lo + hi) >>> 1;
			if (arr[mid + 1] <= target) lo = mid + 1;
			else hi = mid;
		}
		return lo;
	}

	$: windowSlice = (() => {
		if (!virtualized || !offsets) {
			return { start: 0, end: rows.length, topPad: 0, bottomPad: 0, pinnedOrigin: null };
		}
		const maxScroll = Math.max(0, offsets[rows.length] - viewportHeight);
		const clampedTop = Math.min(scrollTop, maxScroll);
		const first = findOffsetIndex(offsets, clampedTop);
		const last = findOffsetIndex(offsets, clampedTop + viewportHeight);
		const start = Math.max(0, first - OVERSCAN);
		const end = Math.min(rows.length, last + 1 + OVERSCAN);
		let pinnedOrigin = null;
		if (start > 0 && !(rows[start]?.kind === "node" && rows[start]?.depth === 0)) {
			for (let j = start - 1; j >= 0; j--) {
				const cand = rows[j];
				if (cand.kind === "node" && cand.depth === 0) {
					if (cand.open) pinnedOrigin = cand;
					break;
				}
			}
		}
		return {
			start,
			end,
			topPad: offsets[start],
			bottomPad: offsets[rows.length] - offsets[end],
			pinnedOrigin,
		};
	})();
	$: visibleRows = virtualized ? rows.slice(windowSlice.start, windowSlice.end) : rows;
	$: visibleLevels = visibleLevelsOf(visibleRows);
	let lastVisibleKey = null;
	let lastScrollTop = 0;
	$: {
		const scrolled = scrollTop !== lastScrollTop;
		lastScrollTop = scrollTop;
		const key = visibleLevels.join("\n");
		if (key !== lastVisibleKey) {
			lastVisibleKey = key;
			store.setVisible?.(visibleLevels, { defer: scrolled });
		}
	}

	// The ghost rows' bars, as in the table's ghost rows.
	const ghostBar = "block h-2 animate-pulse bg-surface-300 dark:bg-surface-600";
	$: hosts = hostCountLabel(state);
	$: roots = state.levels[""];
	// While Marasi's sitemap job still places older pairs, ghost hosts stand
	// in for the ones it hasn't reached: the whole list when none have
	// arrived, a few after the loaded ones otherwise. The find box only
	// searches what has loaded, so it shows none.
	$: building = !state.complete && !find;
	$: ghostWidths = rows.length ? [0.55, 0.4] : [0.6, 0.45, 0.7, 0.5, 0.4];

	const pad = (depth) => 8 + depth * 14;
	const count = (n) => Number(n).toLocaleString();
	const rowKey = (row, i) =>
		row.kind === "node"
			? `n:${row.node.Name}`
			: row.kind === "more"
				? `m:${row.parent}`
				: row.kind === "failed"
					? `f:${row.parent}`
					: `l:${row.depth}:${i}`;
	// Fast check: 99% of queries have no `sitemap !=` exclusion term, avoiding
	// full query parsing on every visible sitemap row.
	$: hasSitemapExclude = /\bsitemap\s*!=/i.test(queryText);

	function onFindKeydown(event) {
		event.stopPropagation();
		// Escape leaves the box; the × clears it.
		if (event.key === "Escape") findInput?.blur();
	}

	async function switchScope() {
		try {
			await scopeStore.setEnabled(!scopeState.enabled);
		} catch (err) {
			switchDraws++;
			toastError(toastStore, "Failed to switch scope", err);
		}
	}

	async function setPolicy(policy) {
		policyOpen = false;
		try {
			await scopeStore.setDefaultPolicy(policy);
		} catch (err) {
			toastError(toastStore, "Failed to set the default policy", err);
		}
	}

	function onWindowPointerDown(event) {
		if (policyOpen && !policyMenuEl?.contains(event.target)) {
			policyOpen = false;
		}
	}

	function onWindowKeydown(event) {
		if (policyOpen && event.key === "Escape") {
			event.preventDefault();
			event.stopPropagation();
			policyOpen = false;
		}
	}

	let policyListening = false;
	$: if (typeof window !== "undefined") {
		if (policyOpen && !policyListening) {
			policyListening = true;
			window.addEventListener("pointerdown", onWindowPointerDown, true);
			window.addEventListener("keydown", onWindowKeydown, true);
		} else if (!policyOpen && policyListening) {
			policyListening = false;
			window.removeEventListener("pointerdown", onWindowPointerDown, true);
			window.removeEventListener("keydown", onWindowKeydown, true);
		}
	}
	onDestroy(() => {
		if (scrollFrame) cancelAnimationFrame(scrollFrame);
		store.setVisible?.([]);
		if (policyListening && typeof window !== "undefined") {
			policyListening = false;
			window.removeEventListener("pointerdown", onWindowPointerDown, true);
			window.removeEventListener("keydown", onWindowKeydown, true);
		}
	});

	function openRowMenu(event, row) {
		policyOpen = false;
		let x = event.clientX;
		let y = event.clientY;
		if (!x && !y && event.currentTarget?.getBoundingClientRect) {
			const rect = event.currentTarget.getBoundingClientRect();
			x = rect.right;
			y = rect.bottom;
		}
		dispatch("menu", { row, x, y });
	}
</script>

<div class="ledger-sitemap flex h-full min-h-0 flex-col text-sm">
	<DockHeader
		title="Sitemap"
		count={hosts || null}
		status={state.complete ? null : "Sitemap still building"}
		statusTitle="Marasi is still adding older pairs to the sitemap, so some counts are low"
		searchValue={find}
		searchPlaceholder="Find host or path"
		searchLabel="Find a host or path in the sitemap"
		searchClass="ledger-sitemap-find"
		onSearch={(value) => (find = value)}
		onSearchKeydown={onFindKeydown}
		bind:searchInput={findInput}
		tools={[
			{
				label: inScopeFilter ? "Remove in_scope = true from the query" : "Narrow the query to in-scope traffic",
				title: inScopeFilter
					? "Remove in_scope = true from the query"
					: "Narrow the query to in-scope traffic (in_scope = true)",
				icon: Compass,
				class: "ledger-sitemap-in-scope",
				pressed: inScopeFilter,
				onClick: () => dispatch("toggleInScope"),
			},
			{
				label: hostsClosed ? "Expand hosts" : "Expand all",
				icon: ChevronsUpDown,
				class: "ledger-sitemap-expand-all",
				onClick: () => store.expandAll((current) => sitemapRows(current, find, scopeTests)),
			},
			{ label: "Collapse all", icon: ChevronsDownUp, class: "ledger-sitemap-collapse-all", onClick: () => store.collapseAll() },
		]}
		segments={{
			label: "Sitemap filter",
			class: "ledger-sitemap-scope",
			value: scope,
			onChange: (key) => store.setScope(key),
			options: [
				{ key: "all", label: "All", title: "Show all captured hosts and paths" },
				{ key: "in_scope", label: "In scope", title: "Show only nodes matching scope include rules" },
				{
					key: "matching",
					label: "Matching",
					disabled: !querying,
					title: querying ? "Count only traffic matching the query" : "Run a query to count only matching traffic",
				},
			],
		}}
	>
		<div slot="controls" class="sitemap-scope-wrap relative z-20 min-w-0">
			<div class="sitemap-scope-controls flex min-w-0 items-center justify-between gap-1.5 text-xs">
				<div class="sitemap-scope-switch flex min-w-0 items-center" title="Off: everything is captured. The rules are kept." data-testid="sitemap-scope-switch">
					{#key switchDraws}
						<SlideToggle
							name="sitemapScope"
							size="sm"
							active="bg-success-500"
							checked={scopeState.enabled}
							disabled={!scopeState.loaded}
							on:change={switchScope}
						>
							<span class="whitespace-nowrap text-xs">Scope {scopeState.enabled ? "on" : "off"}</span>
						</SlideToggle>
					{/key}
				</div>

				<div class="sitemap-policy-menu relative flex-none" bind:this={policyMenuEl}>
					<button
						type="button"
						data-testid="sitemap-policy-button"
						class="sitemap-policy-button flex h-7 items-center gap-1 whitespace-nowrap bg-surface-500/10 px-1.5 text-2xs hover:bg-surface-500/15 disabled:cursor-not-allowed disabled:opacity-40"
						disabled={!scopeState.loaded || !scopeState.enabled}
						aria-haspopup="menu"
						aria-expanded={policyOpen}
						title={scopeState.enabled ? "What happens to requests no rule matches" : "Scope is off"}
						on:click={() => (policyOpen = !policyOpen)}
					>
						<span class="text-dim-70">Unmatched</span>
						<span class="flex flex-none items-center gap-1">
							<span class="flex items-center gap-1 font-medium">
								<span class="h-1.5 w-1.5 flex-none rounded-full {policyDot(scopeState.defaultPolicy)}"></span>
								<span>{scopeState.defaultPolicy === "in" ? "In" : "Out"}</span>
							</span>
							<ChevronDown size={11} class="flex-none text-dim-60" />
						</span>
					</button>

					{#if policyOpen}
						<div
							data-testid="sitemap-policy-panel"
							class="sitemap-policy-panel absolute right-0 top-full z-50 mt-1 w-44 border border-surface-300-600-token bg-surface-100 py-1 text-xs shadow-xl dark:bg-surface-800"
							role="menu"
						>
							<div class="px-3 pb-1 pt-0.5 text-3xs uppercase tracking-wide text-dim-50">Unmatched traffic</div>
							{#each POLICIES as [policy, label]}
								<button
									type="button"
									role="menuitemradio"
									aria-checked={scopeState.defaultPolicy === policy}
									class="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-surface-200 dark:hover:bg-surface-700"
									on:click={() => setPolicy(policy)}
								>
									<span class="w-3 flex-none">{#if scopeState.defaultPolicy === policy}<Check size={12} />{/if}</span>
									<span class="h-1.5 w-1.5 flex-none rounded-full {policyDot(policy)}"></span>
									<span>{label}</span>
								</button>
							{/each}
						</div>
					{/if}
				</div>
			</div>
		</div>
	</DockHeader>

	<div
		bind:this={scrollerEl}
		class="lp-scroll no-select min-h-0 flex-1 overflow-y-auto pb-10 font-mono text-2xs"
		style:scroll-padding-top={windowSlice.pinnedOrigin ? `${originPx}px` : undefined}
		use:observeSize={{ onHeight: (h) => (viewportHeight = h) }}
		on:scroll={onScrollerScroll}
	>
		{#if windowSlice.pinnedOrigin}
			{@const pinnedRow = windowSlice.pinnedOrigin}
			<SitemapRow
				row={pinnedRow}
				active={pinnedRow.node.Name === activeNode}
				hidden={hasSitemapExclude && isSitemapExcluded(queryText, pinnedRow.node.Name)}
				{scopeState}
				height={originPx}
				pinned
				onToggle={(name) => store.toggle(name)}
				onChoose={(name) => dispatch("choose", name)}
				onExclude={(name) => dispatch("exclude", name)}
				onMenu={openRowMenu}
			/>
		{/if}
		{#if windowSlice.topPad > 0}
			<div style="height:{windowSlice.topPad}px" aria-hidden="true"></div>
		{/if}
		{#each visibleRows as row, i (rowKey(row, windowSlice.start + i))}
			{#if row.kind === "more"}
				<div
					class="ledger-sitemap-more flex items-center gap-2 border-y border-dashed border-surface-500/30 py-[3px] pr-3 font-sans"
					style="padding-left:{pad(row.depth) + 14}px{virtualized ? `;height:${itemPx}px` : ''}"
				>
					<span class="opacity-60">{count(row.hidden)}{row.partial ? "+" : ""} more</span>
					<button class="text-primary-500 hover:underline" on:click={() => store.showMore(row.parent)}
						>Show {row.hidden > 0 ? Math.min(STEP, row.hidden) : STEP} more</button
					>
				</div>
			{:else if row.kind === "loading"}
				<div
					class="ledger-sitemap-ghost flex h-[19px] items-center"
					style="padding-left:{pad(row.depth) + 14}px{virtualized ? `;height:${itemPx}px` : ''}"
					aria-label="Loading"
				>
					<span class="{ghostBar} w-1/2"></span>
				</div>
			{:else if row.kind === "failed"}
				<p
					class="flex items-center gap-1 py-[3px] font-sans text-error-500"
					style="padding-left:{pad(row.depth) + 14}px{virtualized ? `;height:${itemPx}px` : ''}"
				>
					<CircleAlert size={11} /> Couldn't read this level.
				</p>
			{:else}
				<SitemapRow
					{row}
					active={row.node.Name === activeNode}
					hidden={hasSitemapExclude && isSitemapExcluded(queryText, row.node.Name)}
					{scopeState}
					height={virtualized ? (row.depth === 0 ? originPx : itemPx) : null}
					onToggle={(name) => store.toggle(name)}
					onChoose={(name) => dispatch("choose", name)}
					onExclude={(name) => dispatch("exclude", name)}
					onMenu={openRowMenu}
				/>
			{/if}
		{/each}
		{#if windowSlice.bottomPad > 0}
			<div style="height:{windowSlice.bottomPad}px" aria-hidden="true"></div>
		{/if}
		{#if roots?.failed && rows.length === 0}
			<p class="flex items-center justify-center gap-1 p-4 font-sans text-xs text-error-500">
				<CircleAlert size={12} aria-hidden="true" /> Couldn't read the sitemap.
				<button type="button" class="underline" on:click={() => store.reload()}>Try again</button>
			</p>
		{:else if roots && !roots.loading && rows.length === 0 && !building}
			<p class="p-4 text-center font-sans text-xs opacity-60">
				{#if find}Nothing loaded matches “{find}”.{:else if scope === "matching"}No pairs match the query.{:else if scope === "in_scope"}No included nodes.{:else}No traffic yet.{/if}
			</p>
		{:else if !roots || rows.length === 0 || building}
			<!-- Ghost hosts while the first level reads or the sitemap builds. -->
			<div
				class="ledger-sitemap-ghost"
				aria-label={building ? "Marasi is still building the sitemap" : "Loading the sitemap"}
			>
				{#each ghostWidths as width, i}
					<div class="flex h-[26px] items-center gap-2 border-l-4 border-transparent pl-3 pr-2">
						<span class={ghostBar} style="width: {width * 100}%; animation-delay: {i * 120}ms"></span>
						<span class="flex-1"></span>
						<span class="{ghostBar} w-6"></span>
					</div>
				{/each}
			</div>
		{/if}
	</div>
</div>

<style>
	/* Keep the Scope toggle and Unmatched menu on one row for both In and Out
	   across normal dock widths and text sizes; only stack cleanly (left-aligned,
	   full-width button) once the dock is genuinely too narrow for one row. */
	.sitemap-scope-wrap {
		container-type: inline-size;
	}
	@container (max-width: 14.25rem) {
		.sitemap-scope-controls {
			flex-direction: column;
			align-items: stretch;
			gap: 0.375rem;
		}
		.sitemap-policy-menu {
			width: 100%;
		}
		.sitemap-policy-button {
			width: 100%;
			justify-content: space-between;
		}
		.sitemap-policy-panel {
			left: 0;
			right: 0;
			width: auto;
		}
	}
	/* Mobile buttons use larger text and padding, so they stack slightly wider. */
	@container (max-width: 15.5rem) {
		:global(html.mobile) .sitemap-scope-controls {
			flex-direction: column;
			align-items: stretch;
			gap: 0.375rem;
		}
		:global(html.mobile) .sitemap-policy-menu {
			width: 100%;
		}
		:global(html.mobile) .sitemap-policy-button {
			width: 100%;
			justify-content: space-between;
		}
		:global(html.mobile) .sitemap-policy-panel {
			left: 0;
			right: 0;
			width: auto;
		}
	}
	/* Align Skeleton's SlideToggle vertically with the adjacent Unmatched button
	   and use a compact 2:1 track (preserving a circular thumb) so both controls
	   stay on one line inside narrowed docks and under X-Large text size. */
	.sitemap-scope-switch :global(.slide-toggle) {
		display: flex;
		align-items: center;
	}
	.sitemap-scope-switch :global(.slide-toggle-label) {
		display: inline-flex;
		align-items: center;
	}
	.sitemap-scope-switch :global(.slide-toggle-track) {
		width: 2.25rem;
		height: 1.125rem;
	}
	.sitemap-scope-switch :global(.slide-toggle-text) {
		margin-left: 0.375rem;
		line-height: 1;
	}
	:global(html.mobile) .sitemap-scope-switch :global(.slide-toggle-track) {
		width: 2.5rem;
		height: 1.25rem;
	}
	/* Mobile tap targets (html.mobile, lib/platform.js), matching DockHeader's
	   mobile sizing and keeping square edges. */
	:global(html.mobile) .sitemap-policy-button {
		height: 2.25rem;
		padding-left: 0.625rem;
		padding-right: 0.625rem;
		font-size: 0.75rem;
	}
	:global(html.mobile) .sitemap-policy-panel > button {
		padding: 0.75rem 1rem;
		font-size: 0.875rem;
	}
</style>

<script>
	// The Ledger's sitemap dock, in the Launchpad tree's style: one scroll
	// container, open origins sticky at the top, each level showing its
	// busiest children with "Show more". Choosing a node narrows the query;
	// the eye-off button leaves it out. Rows come from the sitemap store
	// (sitemapRows); this component only renders.
	import { createEventDispatcher } from "svelte";
	import {
		ChevronDown,
		ChevronRight,
		ChevronsDownUp,
		CircleAlert,
		Eye,
		EyeOff,
		FileText,
		Folder,
		FolderOpen,
		Globe,
	} from "lucide-svelte";
	import { isPlaceholder, isSitemapExcluded, sitemapExcludeTerm, sitemapTerm } from "./sitemap.js";
	import { hostCountLabel, sitemapRows, sitemapScope, STEP } from "../../stores/sitemapStore";
	import DockHeader from "../dock/DockHeader.svelte";

	export let store;
	/** The node the query narrows to, or null. */
	export let activeNode = null;
	/** The query's text: the eye button shows which nodes it leaves out. */
	export let queryText = "";
	/** The find box, focused by the dock strip's search button. */
	export let findInput = null;

	const dispatch = createEventDispatcher();
	let find = "";

	$: state = $store;
	$: scope = sitemapScope(state);
	$: querying = !!state.context.query;
	$: rows = sitemapRows(state, find);

	// Counts from before the query or scope changed, until their level is
	// read again: faded and pulsing, so they don't pass for the new answer.
	const staleCount = "ledger-sitemap-stale animate-pulse !opacity-30";
	const STALE_TIP = "Updating for the current query…";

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
		tools={[{ label: "Collapse all", icon: ChevronsDownUp, class: "ledger-sitemap-collapse-all", onClick: () => store.collapseAll() }]}
		segments={{
			label: "Sitemap counts",
			class: "ledger-sitemap-scope",
			value: scope,
			onChange: (key) => store.setScope(key),
			options: [
				{ key: "all", label: "All", title: "Count all traffic" },
				{
					key: "matching",
					label: "Matching",
					disabled: !querying,
					title: querying ? "Count only traffic matching the query" : "Run a query to count only matching traffic",
				},
			],
		}}
	/>

	<div class="lp-scroll no-select min-h-0 flex-1 overflow-y-auto pb-10 font-mono text-2xs">
		{#each rows as row, i (rowKey(row, i))}
			{#if row.kind === "more"}
				<div
					class="ledger-sitemap-more flex items-center gap-2 border-y border-dashed border-surface-500/30 py-[3px] pr-3 font-sans"
					style="padding-left:{pad(row.depth) + 14}px"
				>
					<span class="opacity-60">{count(row.hidden)}{row.partial ? "+" : ""} more</span>
					<button class="text-primary-500 hover:underline" on:click={() => store.showMore(row.parent)}
						>Show {row.hidden > 0 ? Math.min(STEP, row.hidden) : STEP} more</button
					>
				</div>
			{:else if row.kind === "loading"}
				<div
					class="ledger-sitemap-ghost flex h-[19px] items-center"
					style="padding-left:{pad(row.depth) + 14}px"
					aria-label="Loading"
				>
					<span class="{ghostBar} w-1/2"></span>
				</div>
			{:else if row.kind === "failed"}
				<p class="flex items-center gap-1 py-[3px] font-sans text-error-500" style="padding-left:{pad(row.depth) + 14}px">
					<CircleAlert size={11} /> Couldn't read this level.
				</p>
			{:else}
				{@const n = row.node}
				{@const origin = row.depth === 0}
				{@const active = n.Name === activeNode}
				{@const hidden = hasSitemapExclude && isSitemapExcluded(queryText, n.Name)}
				<div
					data-sitemap-node={n.Name}
					class="ledger-sitemap-node group flex items-center gap-1 border-l-4 pr-2 {origin
						? 'py-1 font-sans text-xs'
						: 'py-[2px]'} {origin && row.open ? 'sticky top-0 z-10' : ''} {active
						? 'border-primary-500 bg-surface-200 dark:bg-surface-700'
						: 'border-transparent ' +
							(origin ? 'bg-surface-50 dark:bg-surface-900 ' : '') +
							'hover:bg-surface-100 dark:hover:bg-surface-800'} {row.dimmed ? 'opacity-40' : ''}"
					style="padding-left:{pad(row.depth) - 4}px"
				>
					{#if n.HasChildren}
						<button
							class="opacity-60 hover:opacity-100"
							aria-label="{row.open ? 'Collapse' : 'Expand'} {n.Name}"
							aria-expanded={row.open}
							on:click={() => store.toggle(n.Name)}
						>
							{#if row.open}<ChevronDown size={12} />{:else}<ChevronRight size={12} />{/if}
						</button>
					{:else}<span class="w-3 flex-none"></span>{/if}
					{#if origin}
						<Globe size={13} class="flex-none text-primary-500" />
					{:else if n.HasChildren}
						{#if row.open}<FolderOpen size={12} class="flex-none opacity-60" />{:else}<Folder
								size={12}
								class="flex-none opacity-50"
							/>{/if}
					{:else}<FileText size={12} class="flex-none opacity-40" />{/if}
					<button
						class="min-w-0 flex-1 truncate text-left {origin ? 'font-semibold' : ''} {isPlaceholder(n.Segment)
							? 'italic text-tertiary-600 dark:text-tertiary-400'
							: ''} {active ? 'font-bold' : ''}"
						title={hidden
							? `Show again: remove ${sitemapExcludeTerm(n.Name)}`
							: active
								? `Remove ${sitemapTerm(n.Name)} from the query`
								: `Narrow the query to ${sitemapTerm(n.Name)}`}
						aria-current={active ? "true" : undefined}
						data-dock-pick
						on:click={() => dispatch("choose", n.Name)}
					>
						{origin ? n.Segment : "/" + n.Segment}
					</button>
					<!-- The eye toggles the node's sitemap != term; while the query
					     leaves the node out, it stays shown, in the primary colour. -->
					<button
						class="ledger-sitemap-hide flex-none {hidden
							? 'text-primary-500'
							: 'hidden opacity-50 hover:opacity-100 group-hover:block'}"
						title={hidden
							? `Show again: remove ${sitemapExcludeTerm(n.Name)}`
							: `Leave out of the query: ${sitemapExcludeTerm(n.Name)}`}
						aria-label={hidden ? `Show ${n.Name} again` : `Leave ${n.Name} out of the query`}
						aria-pressed={hidden}
						on:click={() => dispatch("exclude", n.Name)}
					>
						{#if hidden}<Eye size={11} />{:else}<EyeOff size={11} />{/if}
					</button>
					{#if n.Errors}
						<span
							class="flex-none text-3xs text-error-500 {row.stale ? staleCount : ''}"
							title={row.stale ? STALE_TIP : "Server errors (5xx)"}>{count(n.Errors)}</span
						>
					{/if}
					<span
						class="flex-none text-right text-3xs tabular-nums opacity-60 {row.stale ? staleCount : ''}"
						title={row.stale ? STALE_TIP : row.matching !== null ? "Matching the query / all pairs" : "Pairs"}
						>{#if row.matching !== null}<b>{count(row.matching)}</b>/{/if}{count(n.Pairs)}</span
					>
				</div>
			{/if}
		{/each}
		{#if roots?.failed && rows.length === 0}
			<p class="flex items-center justify-center gap-1 p-4 font-sans text-xs text-error-500">
				<CircleAlert size={12} /> Couldn't read the sitemap.
				<button class="underline" on:click={() => store.reload()}>Try again</button>
			</p>
		{:else if roots && !roots.loading && rows.length === 0 && !building}
			<p class="p-4 text-center font-sans text-xs opacity-60">
				{#if find}Nothing loaded matches "{find}".{:else if scope === "matching"}No pairs match the query.{:else}No traffic yet.{/if}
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

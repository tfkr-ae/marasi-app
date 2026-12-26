<script>
	// One node row in the Ledger sitemap tree: used for both scrolling tree
	// rows and the sticky pinned origin header during virtualization.
	import {
		ChevronDown,
		ChevronRight,
		EllipsisVertical,
		Eye,
		EyeOff,
		FileText,
		Folder,
		FolderOpen,
		Globe,
	} from "lucide-svelte";
	import { isPlaceholder, sitemapExcludeTerm, sitemapTerm } from "./sitemap.js";
	import { oneLine } from "../oneLine.js";

	export let row;
	export let active = false;
	export let hidden = false;
	export let scopeState;
	/** Fixed height in px when virtualized, else null. */
	export let height = null;
	/** True for the sticky pinned origin overlay above the virtualized window. */
	export let pinned = false;
	export let onToggle = (name) => {};
	export let onChoose = (name) => {};
	export let onExclude = (name) => {};
	export let onMenu = (event, row) => {};

	// Counts from before the query or scope changed, until their level is
	// read again: faded and pulsing, so they don't pass for the new answer.
	const staleCount = "ledger-sitemap-stale animate-pulse !opacity-30";
	const STALE_TIP = "Updating for the current query…";
	const count = (n) => Number(n).toLocaleString();

	$: n = row.node;
	$: origin = row.depth === 0;
	$: inScope = n.InScope !== false;
	$: scopeOn = scopeState.enabled;
	$: partial = scopeOn && !inScope && Boolean(row.partialInScope);
	$: outOfScope = scopeOn && !inScope && !partial;
	$: excludedByRule = outOfScope && scopeState.defaultPolicy === "in";
	$: scopeStatusTitle = !scopeOn
		? "Scope is off · everything is captured"
		: inScope
			? "In scope"
			: partial
				? "Partially in scope"
				: excludedByRule
					? "Excluded from scope"
					: "Out of scope";
</script>

<!-- svelte-ignore a11y-no-static-element-interactions -->
<div
	data-sitemap-node={n.Name}
	class="ledger-sitemap-node group flex items-center gap-1 border-l-4 pr-2 {origin
		? 'py-1 font-sans text-xs'
		: 'py-[2px]'} {origin && row.open ? 'sticky top-0 z-10' : ''} {active
		? 'border-primary-500 bg-surface-200 dark:bg-surface-700'
		: 'border-transparent ' +
			(origin ? 'bg-surface-50 dark:bg-surface-900 ' : '') +
			'hover:bg-surface-100 dark:hover:bg-surface-800'} {row.dimmed ? 'opacity-40' : ''}"
	style="padding-left:{4 + row.depth * 14}px{height ? `; height:${height}px` : ''}{pinned ? `; margin-bottom:-${height}px` : ''}"
	on:contextmenu|preventDefault={(event) => onMenu(event, row)}
>
	{#if n.HasChildren}
		<button
			type="button"
			class="opacity-60 hover:opacity-100"
			aria-label="{row.open ? 'Collapse' : 'Expand'} {n.Name}"
			aria-expanded={row.open}
			on:click={() => onToggle(n.Name)}
		>
			{#if row.open}<ChevronDown size={12} aria-hidden="true" />{:else}<ChevronRight size={12} aria-hidden="true" />{/if}
		</button>
	{:else}<span class="w-3 flex-none"></span>{/if}
	<span class="ledger-sitemap-scope-glyph flex w-3 flex-none items-center justify-center" title={scopeStatusTitle}>
		{#if !scopeOn}
			<span class="h-1.5 w-1.5 rounded-full bg-surface-400/50" data-scope-status="off"></span>
		{:else if inScope}
			<span class="h-2 w-2 rounded-full bg-success-500" data-scope-status="in"></span>
		{:else if partial}
			<span class="sitemap-scope-partial h-2 w-2 rounded-full border border-success-500" data-scope-status="partial"></span>
		{:else if excludedByRule}
			<span class="h-2 w-2 rounded-full bg-error-500" data-scope-status="excluded"></span>
		{:else}
			<span class="h-2 w-2 rounded-full border border-surface-400" data-scope-status="out"></span>
		{/if}
	</span>
	{#if origin}
		<Globe size={13} aria-hidden="true" class="flex-none {outOfScope ? 'text-dim-50' : 'text-primary-500'}" />
	{:else if n.HasChildren}
		{#if row.open}<FolderOpen size={12} aria-hidden="true" class="flex-none {outOfScope ? 'text-dim-30' : 'text-dim-60'}" />{:else}<Folder
				size={12}
				aria-hidden="true"
				class="flex-none {outOfScope ? 'text-dim-30' : 'text-dim-50'}"
			/>{/if}
	{:else}<FileText size={12} aria-hidden="true" class="flex-none {outOfScope ? 'text-dim-30' : 'text-dim-40'}" />{/if}
	<button
		type="button"
		class="min-w-0 flex-1 truncate text-left {origin ? 'font-semibold' : ''} {isPlaceholder(n.Segment)
			? 'italic'
			: ''} {outOfScope
			? 'text-dim-50'
			: isPlaceholder(n.Segment)
				? 'text-tertiary-600 dark:text-tertiary-400'
				: ''} {active ? 'font-bold' : ''}"
		title={hidden
			? `Show again: remove ${sitemapExcludeTerm(n.Name)}`
			: active
				? `Remove ${sitemapTerm(n.Name)} from the query`
				: `Narrow the query to ${sitemapTerm(n.Name)}`}
		aria-current={active ? "true" : undefined}
		data-dock-pick
		on:click={() => onChoose(n.Name)}
	>
		{oneLine(origin ? n.Segment : "/" + n.Segment)}
	</button>
	<!-- The eye toggles the node's sitemap != term; hidden while this
	     node is the active sitemap = filter, staying consistent with the
	     context menu. -->
	{#if !active}
		<button
			type="button"
			class="ledger-sitemap-hide flex-none {hidden
				? 'text-primary-500'
				: 'hidden opacity-50 hover:opacity-100 group-hover:block group-focus-within:block focus-visible:block'}"
			title={hidden
				? `Show again: remove ${sitemapExcludeTerm(n.Name)}`
				: `Leave out of the query: ${sitemapExcludeTerm(n.Name)}`}
			aria-label={hidden ? `Show ${n.Name} again` : `Leave ${n.Name} out of the query`}
			aria-pressed={hidden}
			on:click={() => onExclude(n.Name)}
		>
			{#if hidden}<Eye size={11} aria-hidden="true" />{:else}<EyeOff size={11} aria-hidden="true" />{/if}
		</button>
	{/if}
	<button
		type="button"
		class="ledger-sitemap-menu-trigger hidden flex-none text-dim-50 hover:text-dim-100 group-hover:block group-focus-within:block focus-visible:block"
		title="Actions (right-click)"
		aria-label="Actions for {n.Name}"
		on:click|stopPropagation={(event) => onMenu(event, row)}
	>
		<EllipsisVertical size={11} aria-hidden="true" />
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

<style>
	/* Half-filled circle for out-of-scope parent nodes that contain in-scope paths. */
	.sitemap-scope-partial {
		background: linear-gradient(90deg, rgb(var(--color-success-500)) 50%, transparent 50%);
	}
</style>

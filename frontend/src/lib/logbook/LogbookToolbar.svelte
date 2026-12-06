<script>
	// The Logbook toolbar, built like the Ledger's: a borderless search of
	// fixed width, the Findings and Test cases toggles, the Severity,
	// Category and Tags menus (the Ledger's ToolbarMenu, each of fixed
	// width, narrowing only when a large Text size leaves no room), and
	// Export at the far end. A filter that doesn't apply to the
	// kind on show is disabled in place, and a pressed toggle changes its
	// background only, so nothing here moves as the filters change.
	import { BookCheck, Bug, Folder, Hash, Search, ShieldAlert, SquareArrowRight, X } from "lucide-svelte";
	import ToolbarMenu from "../ledger/ToolbarMenu.svelte";
	import OptionList from "./OptionList.svelte";
	import { SEVERITY_MARK } from "./severityColors.js";
	import { SEVERITIES, severityCountsOf, testCaseCountsOf } from "../../stores/logbookStore";

	export let store;
	export let onExport = () => {};
	export let exportDisabled = false;
	export let searchInput = null;

	$: filters = $store.filters;
	$: severityCounts = severityCountsOf($store);
	$: severityOptions = SEVERITIES.map((s) => ({ value: s, count: severityCounts[s], mark: SEVERITY_MARK[s] }));
	$: testCaseCounts = testCaseCountsOf($store);
	$: active =
		filters.q !== "" ||
		filters.kind !== "all" ||
		filters.severities.length > 0 ||
		filters.categories.length > 0 ||
		filters.tags.length > 0 ||
		filters.status !== "all";

	// One value shows by name, several by their number.
	const badge = (values) => (values.length === 1 ? values[0] : values.length ? String(values.length) : "");
	const item = "flex flex-none items-center gap-1.5 whitespace-nowrap border-l border-surface-300-600-token px-3 text-sm";

	function onSearchKeydown(event) {
		if (event.key === "Escape") {
			event.stopPropagation();
			searchInput?.blur();
		}
	}
</script>

<div
	class="logbook-toolbar relative flex min-h-11 flex-none items-stretch border-b border-surface-300-600-token bg-surface-50 dark:bg-surface-900"
>
	<div class="logbook-search flex w-64 flex-none items-center gap-2 pl-3 pr-2">
		<Search size={15} class="shrink-0 text-dim-70" />
		<input
			id="logbookSearch"
			bind:this={searchInput}
			class="h-8 min-w-0 flex-1 border-0 bg-transparent p-0 text-xs focus:ring-0"
			placeholder="Search"
			aria-label="Search the Logbook"
			value={filters.q}
			on:input={(e) => store.setQuery(e.currentTarget.value)}
			on:keydown={onSearchKeydown}
		/>
		{#if active}
			<button
				id="logbookClearFilters"
				class="flex-none text-dim-70 hover:text-dim-100"
				title="Clear search and filters"
				aria-label="Clear search and filters"
				on:click={() => store.clearFilters()}><X size={15} /></button
			>
		{/if}
	</div>
	{#each [["findings", "Findings", Bug], ["testCases", "Test cases", BookCheck]] as [kind, label, icon]}
		{@const on = filters.kind === kind}
		<button
			id="logbookKind-{kind}"
			class="{item} {on ? 'bg-surface-200-700-token' : 'hover:bg-surface-200-700-token'}"
			title={label}
			aria-pressed={on}
			on:click={() => store.setKind(on ? "all" : kind)}
			><span class="toolbar-icon"><svelte:component this={icon} size={15} class="text-dim-70" /></span><span
				class="toolbar-label">{label}</span
			></button
		>
	{/each}
	<ToolbarMenu
		id="logbookSeverity"
		label="Severity"
		icon={ShieldAlert}
		title="Findings by severity"
		badge={badge(filters.severities)}
		widthClass="w-48 min-w-0 shrink"
		panelClass="w-56"
		disabled={filters.kind === "testCases"}
	>
		<OptionList options={severityOptions} selected={filters.severities} onChange={store.setSeverities} />
	</ToolbarMenu>
	<ToolbarMenu
		id="logbookCategory"
		label="Category"
		icon={Folder}
		title="Test cases by category"
		badge={badge(filters.categories)}
		widthClass="w-48 min-w-0 shrink"
		panelClass="w-60"
		disabled={filters.kind === "findings"}
	>
		<OptionList options={testCaseCounts.categories} selected={filters.categories} onChange={store.setCategories} />
	</ToolbarMenu>
	<ToolbarMenu
		id="logbookTags"
		label="Tags"
		icon={Hash}
		title="Test cases by tag"
		badge={badge(filters.tags)}
		widthClass="w-40 min-w-0 shrink"
		panelClass="w-52"
		disabled={filters.kind === "findings"}
	>
		<OptionList options={testCaseCounts.tags} selected={filters.tags} mono onChange={store.setTags} />
	</ToolbarMenu>
	<span class="flex-1 border-l border-surface-300-600-token"></span>
	<button
		id="logbookExport"
		class="{item} {exportDisabled ? 'cursor-not-allowed opacity-40' : 'hover:bg-surface-200-700-token'}"
		disabled={exportDisabled}
		title="Export"
		on:click={onExport}><SquareArrowRight size={15} class="text-dim-70" /><span class="toolbar-label">Export</span></button
	>
</div>

<style>
	/* The mobile layout (html.mobile, lib/platform.js). The selectors are
	   global, as app.css's shared mobile rules are, so they weigh the same
	   against Skeleton's and Tailwind's classes. */
	:global(html.mobile .logbook-toolbar) {
		container-type: inline-size;
	}
	/* The mobile Logbook toolbar at its narrowest: the search takes its own row
	   above the filters. */
	@media (max-width: 40rem) {
		:global(html.mobile .logbook-toolbar) {
			flex-wrap: wrap;
		}
	}

	/* The mobile layout (html.mobile, lib/platform.js). The selectors are
	   global, as app.css's shared mobile rules are, so they weigh the same
	   against Skeleton's and Tailwind's classes. */
	/* The mobile Logbook toolbar, the Ledger's treatment: short of room (the
	   outline open) the search narrows and the menus take their own width;
	   shorter still, every button drops to its icon. Each keeps its title.
	   The kind toggles' icons (.toolbar-icon) show only then. */
	:global(.toolbar-icon) {
		display: none;
	}
	@container (max-width: 56rem) {
		:global(html.mobile .logbook-toolbar .logbook-search) {
			width: auto;
			flex: 1 1 0%;
			min-width: 7rem;
		}
		:global(html.mobile .logbook-toolbar .toolbar-menu) {
			width: auto;
			flex: none;
		}
	}
	@container (max-width: 44rem) {
		:global(html.mobile .logbook-toolbar .toolbar-label) {
			display: none;
		}
		:global(html.mobile .logbook-toolbar .toolbar-icon) {
			display: contents;
		}
	}
	@container (max-width: 30rem) {
		:global(html.mobile .logbook-toolbar .logbook-search) {
			flex-basis: 100%;
			min-height: 2.75rem;
			border-bottom: 1px solid rgb(var(--color-surface-500) / 0.3);
		}
		:global(html.mobile .logbook-toolbar > *) {
			min-height: 2.75rem;
		}
	}
</style>

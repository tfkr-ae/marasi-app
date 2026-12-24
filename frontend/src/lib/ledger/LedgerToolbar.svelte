<script>
	// The Ledger's toolbar: the query box with its status and the Live button, the saved queries, Highlights, Marks, Types and Columns menus (a sheet on a phone), and the query fields panel.
	import { onMount, tick } from "svelte";
	import { writable } from "svelte/store";
	import { getModalStore, getToastStore, modeCurrent } from "@skeletonlabs/skeleton";
	import { Search, X, LoaderCircle, CircleHelp, CircleAlert, TriangleAlert, Tags, Highlighter, Columns3 } from "lucide-svelte";
	import ColumnsMenu from "./ColumnsMenu.svelte";
	import { mobile } from "../platform.js";
	import QueryFieldList from "../components/QueryFieldList.svelte";
	import LedgerQueryBox from "./LedgerQueryBox.svelte";
	import SavedQueriesMenu from "./SavedQueriesMenu.svelte";
	import { readyMadeQueries, savedQueriesStore, setSavedQueriesToolbarMounted } from "../../stores/savedQueriesStore";
	import { appendToQuery } from "../ledgerQueryFields";
	import ToolbarMenu from "./ToolbarMenu.svelte";
	import MarksMenu from "./MarksMenu.svelte";
	import HighlightsMenu from "./HighlightsMenu.svelte";
	import { activeHighlightCount } from "./highlights.js";
	import { activeMarkCount } from "./marks.js";
	import { highlightCounts, markCounts, setLedgerToolbarMounted } from "../../stores/ledgerMenuCounts.js";
	import LedgerTypesMenu from "./LedgerTypesMenu.svelte";
	import { primaryVariant } from "../launchpad/format.js";
	import { highlightPalette, renameHighlight } from "../../stores/highlightsStore";
	import { select } from "../storeSelect.js";
	import { toastError as showError } from "../toasts.js";
	import {
		ledgerStore,
		isQueryActive,
		isLiveNewestFirst,
		indexWarning,
		countLabel,
	} from "../../stores/ledgerStore";

	// True while the table shows ghost rows; the match count reads "Querying…".
	export let ghostRows = false;
	/** The table's columns hidden for room; the Columns button counts them. */
	export let columnsSqueezed = [];
	let columnsOpen = false;
	// The Columns menu opened at the pointer ({ x, y }, px), or null.
	let columnsAt = null;
	let columnsPopup;
	$: columnsTitle = columnsSqueezed.length ? `Columns · ${columnsSqueezed.length} hidden for room` : "Columns";

	// The phone's Columns sheet reads the columns hidden for room live.
	const modalStore = getModalStore();
	const squeezedNow = writable([]);
	$: squeezedNow.set(columnsSqueezed);

	// Preload Highlights, Marks, and Saved-query dropdown counts once the
	// researcher actually opens the Ledger, avoiding 20+ background count scans
	// during Home startup. Also keeps resync/load scheduling active while mounted.
	onMount(() => {
		setLedgerToolbarMounted(true);
		setSavedQueriesToolbarMounted(true);
		return () => {
			setLedgerToolbarMounted(false);
			setSavedQueriesToolbarMounted(false);
		};
	});

	/**
	 * Opens the Columns menu, focused so Esc closes it: under its button
	 * (⌘K Columns…), or at `at` ({ x, y }, px; a header right-click). On a
	 * phone, the Columns sheet.
	 */
	export async function openColumns(at = null) {
		if ($mobile) {
			if (!$modalStore[0]) {
				modalStore.trigger({ type: "component", component: "LedgerColumns", meta: { squeezed: squeezedNow } });
			}
			return;
		}
		columnsOpen = !at;
		columnsAt = at;
		await tick();
		if (at && columnsPopup) {
			// Kept on screen, 8px from its edges.
			const box = columnsPopup.getBoundingClientRect();
			columnsAt = {
				x: Math.max(8, Math.min(at.x, innerWidth - box.width - 8)),
				y: Math.max(8, Math.min(at.y, innerHeight - box.height - 8)),
			};
		}
		document.querySelector("#ledgerColumnsMenu input:not(:disabled)")?.focus();
	}

	function onColumnsPopupKeydown(event) {
		if (event.key !== "Escape") return;
		event.stopPropagation();
		columnsAt = null;
	}

	const query = select(ledgerStore, (state) => state.query);
	const queryText = select(ledgerStore, (state) => state.queryText);
	const queryPending = select(ledgerStore, (state) => state.queryPending);
	const querying = select(ledgerStore, (state) => state.querying);
	const queryActive = select(ledgerStore, (state) => isQueryActive(state.query));
	const statusCount = select(ledgerStore, countLabel);
	const indexNote = select(ledgerStore, indexWarning);
	// The live view: no query typed or running, newest first.
	const inLiveView = select(ledgerStore, (state) => isLiveNewestFirst(state) && !state.queryText);

	const toastStore = getToastStore();
	const toastError = (message, error) => showError(toastStore, message, error);

	// Whether the query box shows the whole query, wrapped.
	let queryExpanded = false;
	let queryFieldsOpen = false;
	let typesMenu;

	$: primary = primaryVariant($modeCurrent);
	// Marasi's error for the text in the query box, underlined there; an
	// error for text since edited is stale.
	$: queryBoxError = $query.error?.query === $queryText ? $query.error : null;

	/** Opens or closes the query fields panel. */
	export function toggleQueryFields() {
		queryFieldsOpen = !queryFieldsOpen;
	}

	/** Focuses the Types menu's find box. */
	export function focusExclusion() {
		typesMenu?.focusFind();
	}

	// Appends a field-list example to the query box and runs it like typing.
	function insertQueryExample(example) {
		const text = appendToQuery($queryText, example);
		ledgerStore.setQueryText(text);
		ledgerStore.scheduleQuery(text);
		document.getElementById("searchBox")?.focus();
	}

	$: activeMarks = activeMarkCount($queryText);
	$: activeHighlights = activeHighlightCount($queryText);

	function onRenameHighlight({ number, label, allProjects }) {
		renameHighlight(number, label, { allProjects }).catch((error) =>
			toastError(`Failed to rename highlight ${number}`, error),
		);
	}

	// Closes the toolbar's panels on a click outside them.
	function onWindowPointerDown(event) {
		if (columnsAt && !columnsPopup?.contains(event.target)) columnsAt = null;
		if (queryFieldsOpen && !event.target.closest?.(".ledger-query-fields, #ledgerQueryFieldsToggle")) {
			queryFieldsOpen = false;
		}
	}
</script>

<svelte:window on:pointerdown={onWindowPointerDown} />

<!-- Toolbar: the query box, then the menus. -->
<div
	class="ledger-toolbar relative flex min-h-11 flex-none items-stretch border-b border-surface-300-600-token bg-surface-50 dark:bg-surface-900 {queryExpanded ? 'ledger-toolbar-expanded' : ''}"
>
	<!-- The search area: the query box and the Live indicator. The
	     ready-made queries span it. -->
	<div
		class="ledger-search flex min-w-0 flex-1 items-stretch {queryBoxError || ($queryActive && $indexNote)
			? 'ledger-search-notice'
			: ''}"
	>
		<!-- An expanded query wraps, and the toolbar grows to show it all. The
		     controls either side of the box stay on its first line: each group
		     is one query line tall (.ledger-query-line). On a narrow search bar
		     the error (or index notice) drops onto its own line below so the
		     query, its controls and the full message all stay clear. -->
		<div
			class="ledger-search-input flex min-w-0 flex-1 gap-2 pl-3 {queryExpanded ? 'items-start py-3' : 'items-center'}"
		>
			<span class="ledger-search-icon ledger-query-line flex shrink-0 items-center">
				{#if $queryPending || $querying}
					<span
						class="ledger-querying flex shrink-0"
						title="Querying Marasi…"
						role="status"
						aria-label="Querying Marasi"><LoaderCircle size={15} class="animate-spin opacity-70" /></span
					>
				{:else}
					<Search size={15} class="shrink-0 opacity-70" />
				{/if}
			</span>
			<LedgerQueryBox
				bind:expanded={queryExpanded}
				value={$queryText}
				error={queryBoxError}
				readyMade={$readyMadeQueries}
				on:change={(e) => {
					ledgerStore.setQueryText(e.detail);
					ledgerStore.scheduleQuery(e.detail);
				}}
				on:run={() => ledgerStore.runQuery($queryText)}
			/>
			{#if queryBoxError}
				<span
					id="ledgerQueryError"
					class="ledger-query-notice ledger-query-line flex min-w-0 max-w-[24rem] items-center gap-1 text-xs text-error-500"
					role="alert"
					title={queryBoxError.position
						? `Position ${queryBoxError.position}: ${queryBoxError.message}`
						: queryBoxError.message}
					><CircleAlert size={14} class="ledger-query-notice-icon shrink-0" /><span
						class="ledger-query-notice-text truncate">{queryBoxError.message}</span
					></span
				>
			{:else if $queryActive}
				<span id="ledgerQueryMatchCount" class="ledger-query-count ledger-query-line flex min-w-0 items-center truncate whitespace-nowrap text-xs opacity-70"
					>{ghostRows ? "Querying…" : $statusCount}</span
				>
				{#if $indexNote}
					<span
						id="ledgerIndexBuilding"
						class="ledger-query-notice ledger-query-line flex min-w-0 items-center gap-1 whitespace-nowrap text-xs text-warning-800 dark:text-warning-400"
						role="status"
						title="Marasi is still indexing older pairs, so text matches may be missing"
						><TriangleAlert size={13} class="ledger-query-notice-icon shrink-0" /><span
							class="ledger-query-notice-text truncate">{$indexNote}</span
						></span
					>
				{/if}
			{/if}
			<div class="ledger-search-actions ledger-query-line flex shrink-0 items-center gap-2">
				{#if $queryText}
					<button
						id="ledgerQueryClear"
						type="button"
						class="shrink-0 opacity-70 hover:opacity-100"
						title="Clear query (Esc)"
						aria-label="Clear query"
						on:click={() => ledgerStore.clearQuery()}
					>
						<X size={15} />
					</button>
				{/if}
				<button
					id="ledgerQueryFieldsToggle"
					type="button"
					class="btn btn-sm shrink-0 px-2 {queryFieldsOpen ? primary : 'opacity-70 hover:opacity-100'}"
					title="Query fields"
					aria-label="Query fields"
					aria-expanded={queryFieldsOpen}
					aria-controls="ledgerQueryFields"
					on:click={() => (queryFieldsOpen = !queryFieldsOpen)}
				>
					<CircleHelp size={15} />
				</button>
			</div>
		</div>
		{#if $inLiveView}
			<span
				id="ledgerLive"
				class="flex items-center px-3 text-sm"
				title="The live view: every pair, newest first"
				><span class="ledger-query-line flex items-center gap-1.5"
					><span class="h-2 w-2 rounded-full bg-success-500"></span><span class="toolbar-label">Live</span></span
				></span
			>
		{:else}
			<button
				id="ledgerLive"
				type="button"
				class="flex items-center px-3 text-sm hover:bg-surface-200-700-token"
				title="Back to the live view: clears the query and the sort"
				on:click={() => ledgerStore.backToLive()}
				><span class="ledger-query-line flex items-center gap-1.5"
					><span class="h-2 w-2 rounded-full bg-surface-400"></span><span class="toolbar-label">Live</span></span
				></button
			>
		{/if}
	</div>
	<SavedQueriesMenu
		queryText={$queryText}
		valid={$queryActive && !$queryPending && !queryBoxError && $query.ranQuery === $queryText}
		on:apply
	/>
	<ToolbarMenu
		id="ledgerHighlights"
		label="Highlights"
		icon={Highlighter}
		title="Pairs by highlight"
		badge={activeHighlights ? String(activeHighlights) : ""}
		panelClass="w-72"
		on:open={() => (highlightCounts.setOpen(true), highlightCounts.load())}
		on:close={() => highlightCounts.setOpen(false)}
	>
		<HighlightsMenu
			queryText={$queryText}
			counts={$highlightCounts}
			palette={$highlightPalette}
			on:toggle={(e) => ledgerStore.toggleQueryTerm(e.detail)}
			on:rename={(e) => onRenameHighlight(e.detail)}
		/>
	</ToolbarMenu>
	<ToolbarMenu
		id="ledgerMarks"
		label="Marks"
		icon={Tags}
		title="Pairs with a note or a link"
		badge={activeMarks ? String(activeMarks) : ""}
		panelClass="w-64"
		on:open={() => (markCounts.setOpen(true), markCounts.load())}
		on:close={() => markCounts.setOpen(false)}
	>
		<MarksMenu
			queryText={$queryText}
			counts={$markCounts}
			on:toggle={(e) => ledgerStore.toggleQueryTerm(e.detail)}
		/>
	</ToolbarMenu>
	<LedgerTypesMenu bind:this={typesMenu} />
	{#if $mobile}
		<!-- A phone's Columns opens a sheet (ColumnsSheet.svelte). -->
		<div class="toolbar-menu relative flex items-stretch border-l border-surface-300-600-token">
			<button
				id="ledgerColumnsButton"
				type="button"
				class="flex min-w-0 flex-1 items-center justify-center gap-1 px-1 text-sm"
				title={columnsTitle}
				on:click={openColumns}
			>
				<!-- The icon stays beside the +N, however narrow the button. -->
				<Columns3 size={15} class="shrink-0 opacity-70" />
				<span class="toolbar-label">Columns</span>
				{#if columnsSqueezed.length}<span class="badge {primary} px-1.5 py-0 text-3xs">+{columnsSqueezed.length}</span
					>{/if}
			</button>
		</div>
	{:else}
		<ToolbarMenu
			id="ledgerColumns"
			label="Columns"
			icon={Columns3}
			title={columnsTitle}
			badge={columnsSqueezed.length ? `+${columnsSqueezed.length}` : ""}
			panelClass="w-56"
			bind:open={columnsOpen}
			on:open={() => (columnsAt = null)}
		>
			<ColumnsMenu squeezed={columnsSqueezed} />
		</ToolbarMenu>
		{#if columnsAt}
			<!-- A header right-click's Columns menu, at the pointer. -->
			<!-- svelte-ignore a11y-no-noninteractive-element-interactions -->
			<div
				bind:this={columnsPopup}
				id="ledgerColumnsPopup"
				class="fixed z-50 max-h-[60vh] w-56 overflow-auto border border-surface-300-600-token bg-surface-100-800-token shadow-xl"
				style="left: {columnsAt.x}px; top: {columnsAt.y}px"
				role="dialog"
				aria-label="Columns"
				on:keydown={onColumnsPopupKeydown}
			>
				<ColumnsMenu squeezed={columnsSqueezed} />
			</div>
		{/if}
	{/if}
	{#if queryFieldsOpen}
		<div
			id="ledgerQueryFields"
			class="ledger-query-fields absolute left-0 top-full z-40 max-h-[50vh] w-[40rem] max-w-[90%] overflow-auto border border-l-0 border-surface-300-600-token bg-surface-100-800-token p-3 shadow-xl"
		>
			<QueryFieldList on:insert={(e) => insertQueryExample(e.detail)} />
		</div>
	{/if}
</div>

<style>
	/* Short of room (phones, or desktop with a wide sitemap), the toolbar
	   buttons drop their labels to icons and the search area puts its error
	   or index notice on a line of its own under the query box. */
	.ledger-toolbar {
		container: ledger-toolbar / inline-size;
	}
	.ledger-search {
		container: ledger-search / inline-size;
	}
	/* One line of the query box: its 0.875rem text at line-height 1.5. */
	.ledger-toolbar :global(.ledger-query-line) {
		height: 1.3125rem;
	}
	/* Expanded, the toolbar grows, so Live and the menu buttons put their
	   label on the query's first line rather than in the middle: their one
	   flex line packs to the top, its icon and text still centred on it. */
	.ledger-toolbar-expanded :global(#ledgerLive),
	.ledger-toolbar-expanded > :global(div > button) {
		flex-wrap: wrap;
		align-content: flex-start;
		padding-top: 0.75rem;
	}

	/* The labels go once the six labelled buttons and the search area's
	   shortest one-line width (icon, a 2.5rem query box, its controls and
	   Live) no longer fit, about 49rem. On a desktop the icon-only buttons
	   then take 0.5rem a side, so a toolbar as narrow as before the Columns
	   button keeps one line. */
	@container ledger-toolbar (max-width: 50rem) {
		.ledger-toolbar :global(.toolbar-label) {
			display: none;
		}
		:global(html:not(.mobile)) .ledger-toolbar > :global(.toolbar-menu > button),
		:global(html:not(.mobile)) .ledger-toolbar > :global(.ledger-types > button),
		:global(html:not(.mobile)) .ledger-toolbar :global(#ledgerLive) {
			padding-left: 0.5rem;
			padding-right: 0.5rem;
		}
	}

	/* On a narrow search bar, keep the query box and its controls on the first
	   line and drop the error or index notice onto a full-width wrapped line
	   underneath so nothing overlaps and the full message stays readable. */
	@container ledger-search (max-width: 36rem) {
		.ledger-search-input {
			flex-wrap: wrap;
			row-gap: 0.375rem;
		}
		.ledger-search-notice .ledger-search-input {
			padding-top: 0.6875rem;
			padding-bottom: 0.5rem;
		}
		.ledger-toolbar-expanded .ledger-search-notice .ledger-search-input {
			padding-top: 0.75rem;
			padding-bottom: 0.75rem;
		}
		.ledger-search-icon {
			order: 1;
		}
		.ledger-search :global(.ledger-query-box) {
			order: 2;
			min-width: 2.5rem;
		}
		.ledger-search :global(.ledger-query-box-expanded) {
			flex: 1 1 0%;
		}
		.ledger-query-count {
			order: 3;
		}
		.ledger-search-actions {
			order: 4;
		}
		.ledger-query-notice {
			order: 5;
			flex: 1 0 100%;
			max-width: none;
			height: auto;
			align-items: flex-start;
			white-space: normal;
			padding-right: 0.5rem;
		}
		.ledger-query-notice :global(.ledger-query-notice-icon) {
			margin-top: 0.125rem;
		}
		.ledger-query-notice-text {
			white-space: normal;
			overflow: visible;
			text-overflow: clip;
		}
		.ledger-search-notice :global(#ledgerLive) {
			align-self: flex-start;
			min-height: 2.75rem;
		}
		.ledger-toolbar-expanded .ledger-search-notice :global(#ledgerLive) {
			align-self: stretch;
			min-height: 0;
		}
	}

	/* The mobile layout (html.mobile, lib/platform.js). The selectors are
	   global, as app.css's shared mobile rules are, so they weigh the same
	   against Skeleton's and Tailwind's classes. */
	/* A narrow toolbar puts the search area on a row of its own and shares
	   the row below among the menu buttons, rather than squeezing the query
	   box to a few letters beside them. It goes by the toolbar's width, not
	   the screen's: an open sitemap narrows it as much as a phone does (the
	   iPhone Duo unfolded in portrait). The six icon-only buttons and Live
	   take about 17rem, and the query box with its controls needs about 15rem
	   to show a useful line, so under 32rem they share no row. The toolbar
	   always wraps on mobile; while everything fits, the search area's zero
	   basis keeps it on one row. */
	:global(html.mobile) .ledger-toolbar {
		flex-wrap: wrap;
	}
	@container ledger-toolbar (max-width: 32rem) {
		:global(html.mobile) .ledger-search {
			flex: 1 0 100%;
			min-height: 2.75rem;
			border-bottom: 1px solid rgb(var(--color-surface-500) / 0.3);
		}
		:global(html.mobile) .ledger-toolbar > :global(.toolbar-menu),
		:global(html.mobile) .ledger-toolbar > :global(.ledger-types) {
			flex: 1 1 3rem;
			min-width: 0;
			min-height: 2.75rem;
		}
		:global(html.mobile) .ledger-search + :global(.toolbar-menu) {
			border-left-width: 0;
		}
		:global(html.mobile) .ledger-toolbar > :global(.toolbar-menu > button),
		:global(html.mobile) .ledger-toolbar > :global(.ledger-types > button) {
			flex: 1 1 0;
			justify-content: center;
		}
		/* The menus' panels span the toolbar, under the button row. */
		:global(html.mobile) .ledger-toolbar :global(.toolbar-menu),
		:global(html.mobile) .ledger-toolbar :global(.ledger-types) {
			position: static;
		}
		:global(html.mobile) .ledger-toolbar :global(.toolbar-panel),
		:global(html.mobile) .ledger-toolbar :global(.ledger-query-fields) {
			left: 0 !important;
			right: 0 !important;
			width: auto !important;
			max-width: none !important;
			max-height: 70vh;
			border-left-width: 0;
			border-right-width: 0;
		}
	}
	/* At phone width the other toolbars' menus (the Logbook's) open full
	   width too. */
	@media (max-width: 40rem) {
		:global(html.mobile .toolbar-menu),
		:global(html.mobile .ledger-types) {
			position: static;
		}
		:global(html.mobile .toolbar-panel),
		:global(html.mobile .ledger-query-fields) {
			left: 0 !important;
			right: 0 !important;
			width: auto !important;
			max-width: none !important;
			max-height: 70vh;
			border-left-width: 0;
			border-right-width: 0;
		}
	}
</style>

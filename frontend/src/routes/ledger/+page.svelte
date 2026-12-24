<script>
	// The Ledger: the sitemap dock (full height), then a one-row toolbar, the
	// windowed table, the drawer below it while a pair is selected, and the
	// status bar. Its state lives in the Ledger store, so the layout and the
	// selection survive page visits.
	// The toolbar is LedgerToolbar.svelte, the row menu LedgerRowMenu.svelte,
	// the row menu's actions ledgerActions.js and the ⌘K menus ledgerMenus.js.
	import { onDestroy, tick } from "svelte";
	import { get } from "svelte/store";
	import { getModalStore, getToastStore, modeCurrent } from "@skeletonlabs/skeleton";
	import { X } from "lucide-svelte";
	import MarasiMenu from "../../lib/components/MarasiMenu/MarasiMenu.svelte";
	import { menuDispatcher, useMenuActions } from "../../lib/keybindings/app.js";
	import { canOpenDrawerMessages } from "../../lib/messages/open.js";
	import Dock from "../../lib/dock/Dock.svelte";
	import { LEDGER_DOCK } from "../../lib/dock/dock.js";
	import LedgerToolbar from "../../lib/ledger/LedgerToolbar.svelte";
	import LedgerTable from "../../lib/ledger/LedgerTable.svelte";
	import LedgerEmpty from "../../lib/ledger/LedgerEmpty.svelte";
	import { proxyAddress } from "../../lib/home/capture.js";
	import { startChrome } from "../../lib/chrome.js";
	import { chromeError, startListener } from "../../lib/globalActions.js";
	import { goToRoute } from "../../lib/navigation.js";
	import { homeStore } from "../../stores/homeStore.js";
	import { connectionStore } from "../../stores/connectionStore.js";
	import MatchedFacets from "../../lib/ledger/MatchedFacets.svelte";
	import { hasMatches, togglePicked } from "../../lib/ledger/matchedIn.js";
	import LedgerSitemap from "../../lib/ledger/LedgerSitemap.svelte";
	import LedgerSitemapMenu from "../../lib/ledger/LedgerSitemapMenu.svelte";
	import { toggleQueryTerm } from "../../lib/ledgerQueryFields.js";
	import { activeSitemapNode, chooseSitemapNode, excludeSitemapNode, stripLabel } from "../../lib/ledger/sitemap.js";
	import { sitemapStore } from "../../stores/sitemapStore";
	import LedgerDrawer from "../../lib/ledger/LedgerDrawer.svelte";
	import { linkedTo } from "../../lib/ledger/drawer.js";
	import LedgerRowMenu from "../../lib/ledger/LedgerRowMenu.svelte";
	import { createLedgerActions } from "../../lib/ledger/ledgerActions.js";
	import { createLedgerMenus } from "../../lib/ledger/ledgerMenus.js";
	import { sameID } from "../../lib/ledger/pairs.js";
	import { select } from "../../lib/storeSelect.js";
	import { positionLabel, rowHighlight } from "../../lib/ledger/table.js";
	import { primaryVariant } from "../../lib/launchpad/format.js";
	import { highlightPalette } from "../../stores/highlightsStore";
	import { testCaseStore } from "../../stores/testCaseStore";
	import { findingStore } from "../../stores/findingStore";
	import { mobile } from "../../lib/platform.js";
	import { pairMenu } from "../../lib/pairEditorMenu.js";
	import { openPageSheet } from "../../lib/overlayIsolation.js";
	import { startResizeDrag } from "../../lib/resizeDrag.js";
	import { clampDrawerSplit, DRAWER_SPLIT } from "../../stores/ledger/state.js";
	import {
		ledgerStore,
		tableRows,
		tableRowsMeta,
		tableRowIndexMap,
		hiddenByTypeCount,
		focusedPair,
		drawerKeybindingState,
		countLabel,
		newMatchesKind,
		newMatchesLabel,
		allSelectedLabel,
		rowMenuTarget,
	} from "../../stores/ledgerStore";

	// The parts of the Ledger store the page follows. Each notifies only when
	// its own value changes.
	const rows = select(ledgerStore, tableRows);
	const rowsMeta = select(ledgerStore, tableRowsMeta);
	const rowIndexMap = select(ledgerStore, tableRowIndexMap);
	const hiddenCount = select(ledgerStore, hiddenByTypeCount);
	const queryText = select(ledgerStore, (state) => state.queryText);
	const ranQuery = select(ledgerStore, (state) => state.query.ranQuery);
	const querying = select(ledgerStore, (state) => state.querying);
	// Ghost rows show only once a read has taken a moment, so a quick one
	// doesn't flash them.
	const GHOST_DELAY_MS = 150;
	let ghost = false;
	let ghostTimer = null;
	$: if ($querying && !ghost && !ghostTimer) {
		ghostTimer = setTimeout(() => {
			ghostTimer = null;
			ghost = true;
		}, GHOST_DELAY_MS);
	} else if (!$querying) {
		clearTimeout(ghostTimer);
		ghostTimer = null;
		ghost = false;
	}
	onDestroy(() => clearTimeout(ghostTimer));
	// An empty table has nothing to flash, so it shows them at once: the
	// first visit lands on the shell with ghost rows while the rows read,
	// or before the read starts while the project is still opening.
	$: ghostRows = ghost || (($querying || $results.loading) && $rows.length === 0);
	// Nothing captured: the live view with no query and no type left out is
	// empty, and the service has said whether its listener is on.
	$: noTraffic =
		$rows.length === 0 &&
		!ghostRows &&
		!$ranQuery &&
		!$hiddenCount &&
		$results.count?.count === 0 &&
		$homeStore.listenerRead;
	const selection = select(ledgerStore, (state) => state.selection);
	const focused = select(ledgerStore, focusedPair);
	const drawerLayout = select(ledgerStore, (state) => state.layout.drawer);
	const drawerKeys = select(ledgerStore, drawerKeybindingState);
	const results = select(ledgerStore, (state) => state.results);
	const sort = select(ledgerStore, (state) => state.sort);
	const statusCount = select(ledgerStore, countLabel);
	// The window rows in view, as the table reports them.
	let inView = { first: 0, last: 0 };
	$: position = positionLabel({ start: $results.start, ...inView, empty: $rows.length === 0 });
	const newKind = select(ledgerStore, newMatchesKind);
	const newLabel = select(ledgerStore, newMatchesLabel);

	const modalStore = getModalStore();
	const toastStore = getToastStore();

	let dock;
	let sitemapFind;
	let table;
	let tableArea;
	let tableBoxEl;
	let drawerBoxEl;
	let toolbar;
	// The table's columns hidden for room, for the toolbar's Columns button.
	let columnsSqueezed = [];
	// The row menu (LedgerRowMenu.svelte): it opens on the selection or a row.
	let rowMenu;
	// The sitemap context menu (LedgerSitemapMenu.svelte).
	let sitemapMenu;

	$: primary = primaryVariant($modeCurrent);
	$: sitemapNode = activeSitemapNode($queryText);
	$: drawerOpen = Boolean($focused);
	// "note" or "metadata" while the drawer shows one in place of the
	// response; a closed drawer reopens on the response.
	let drawerPane = null;
	let drawerResponseMode = "raw";
	$: if (!drawerOpen) drawerPane = null;
	$: focusID = $selection.focus;
	$: focusNumber = $focused ? ledgerStore.pairNumber($focused.ID) : "";
	$: focusHighlight = $focused ? rowHighlight($focused, $highlightPalette) : null;
	$: focusedFindings = $focused ? linkedTo($focused.ID, $findingStore) : [];
	$: focusedTestCases = $focused ? linkedTo($focused.ID, $testCaseStore) : [];
	$: selectedCount = $selection.ids.size;
	// "All N matching selected" after ⌘A, else "".
	const allLabel = select(ledgerStore, allSelectedLabel);
	// "N new" in the newest-first live view: back to the top, with them.
	function showNewAtTop() {
		ledgerStore.goToTop();
		table?.scrollToTop();
	}

	// A jump to a pair: it is selected and, once the drawer it opens has
	// taken its space, scrolled to the middle when it was out of view. The
	// pair being jumped to skips the keep-in-view scroll below, which would
	// put it at an edge first.
	let jumpingTo = null;
	async function selectAndReveal(id) {
		jumpingTo = String(id);
		ledgerStore.selectPair(id);
		await tick();
		table?.reveal(id, { center: true });
		jumpingTo = null;
	}

	// The focused row stays in view as the selection moves.
	$: if (focusID != null && String(focusID) !== jumpingTo) table?.reveal(focusID);

	function closeDrawer() {
		ledgerStore.clearSelection();
		table?.focus();
	}

	// On mobile the open drawer is a page sheet: a swipe down outside its
	// editors (swipeToClose.js) and Android's Back close it, through
	// closeTopOverlay, after any modal above it. Maximised, they first take
	// it back to its split; the next one closes it.
	function stepBackDrawer() {
		if ($drawerLayout.maximised) ledgerStore.toggleDrawerMaximised();
		else closeDrawer();
	}
	let releaseDrawerSheet = null;
	$: if ($mobile && drawerOpen && !releaseDrawerSheet) releaseDrawerSheet = openPageSheet(stepBackDrawer);
	$: if (!($mobile && drawerOpen) && releaseDrawerSheet) {
		releaseDrawerSheet();
		releaseDrawerSheet = null;
	}
	onDestroy(() => releaseDrawerSheet?.());

	// Esc closes the drawer, unless a modal or a text field has the key.
	function onWindowKeydown(event) {
		if (event.key !== "Escape" || !drawerOpen || $modalStore[0]) return;
		const target = event.target;
		if (target?.closest?.("input, textarea, [contenteditable='true'], .cm-editor")) return;
		event.preventDefault();
		closeDrawer();
	}

	// Drag the drawer's top edge to resize it. `drawerResizing` keeps the
	// handle's line shown while the pointer drifts off it mid-drag. During the
	// drag, fix the drawer at max split height and slide it with GPU-composited
	// `translate3d` so pointer moves trigger zero layouts, zero style recalcs,
	// and zero CodeMirror/LedgerTable reflows at 60-120fps; commit once on release.
	let drawerResizing = false;
	let stopDrawerDrag = null;
	$: mobileDrawerFullscreen = Boolean(drawerOpen && $mobile && $drawerLayout.maximised);
	$: if (typeof document !== "undefined") {
		document.documentElement.classList.toggle("has-mobile-fullscreen", mobileDrawerFullscreen);
	}
	onDestroy(() => {
		stopDrawerDrag?.();
		if (typeof document !== "undefined") {
			document.documentElement.classList.remove("has-mobile-fullscreen");
		}
	});
	function startDrawerResize(event) {
		event.preventDefault();
		const rect = tableArea.getBoundingClientRect();
		const areaHeight = rect.height;
		if (!areaHeight || !drawerBoxEl) return;

		drawerResizing = true;
		let liveSplit = $drawerLayout.split;
		const maxH = Math.round(areaHeight * DRAWER_SPLIT.max);
		const startH = Math.round(areaHeight * liveSplit);

		// Pin the table to full height behind the drawer (keeping exact scrollTop
		// and revealing rows immediately when dragging downward) and slide the
		// drawer via compositor transform.
		if (tableBoxEl) tableBoxEl.style.flex = "1 1 0";
		drawerBoxEl.style.position = "absolute";
		drawerBoxEl.style.left = "0";
		drawerBoxEl.style.right = "0";
		drawerBoxEl.style.bottom = "0";
		drawerBoxEl.style.height = `${maxH}px`;
		drawerBoxEl.style.zIndex = "30";
		drawerBoxEl.style.willChange = "transform";
		drawerBoxEl.style.transform = `translate3d(0, ${maxH - startH}px, 0)`;

		const applySplit = (clientY) => {
			const next = clampDrawerSplit((rect.bottom - clientY) / areaHeight);
			if (next === liveSplit) return;
			liveSplit = next;
			const nextH = Math.round(areaHeight * next);
			drawerBoxEl.style.transform = `translate3d(0, ${maxH - nextH}px, 0)`;
		};

		stopDrawerDrag?.();
		stopDrawerDrag = startResizeDrag({
			axis: "row",
			startX: event.clientX,
			startY: event.clientY,
			onFrame: (_x, y) => applySplit(y),
			onEnd: (_x, y) => {
				stopDrawerDrag = null;
				liveSplit = clampDrawerSplit((rect.bottom - y) / areaHeight);
				if (drawerBoxEl) {
					drawerBoxEl.style.position = "";
					drawerBoxEl.style.left = "";
					drawerBoxEl.style.right = "";
					drawerBoxEl.style.bottom = "";
					drawerBoxEl.style.height = "";
					drawerBoxEl.style.zIndex = "";
					drawerBoxEl.style.willChange = "";
					drawerBoxEl.style.transform = "";
					drawerBoxEl.style.flex = `${liveSplit} 1 0`;
				}
				if (tableBoxEl) tableBoxEl.style.flex = `${1 - liveSplit} 1 0`;
				drawerResizing = false;
				ledgerStore.setDrawerSplit(liveSplit);
			},
		});
	}

	// Shows the pair's note or metadata in the drawer, in place of the
	// response (the row menu's Add note…/Edit note… and Metadata).
	function showInDrawer(id, pane) {
		if (!sameID($focused?.ID, id)) ledgerStore.focusPair(id);
		drawerPane = pane;
	}

	// ⌘⇧N and ⌘⇧M: the note or metadata pane, or back to the response.
	function toggleDrawerPane(pane) {
		if ($modalStore[0]) return;
		drawerPane = drawerPane === pane ? null : pane;
	}

	// ⌘⌥R: toggle the response pane between Raw HTTP and Rendered preview.
	// If Note or Metadata is currently shown, switch back to Response in Render mode.
	function toggleDrawerRender() {
		if ($modalStore[0] || !drawerOpen) return;
		if (drawerPane !== null) {
			drawerPane = null;
			drawerResponseMode = "render";
		} else {
			drawerResponseMode = drawerResponseMode === "render" ? "raw" : "render";
		}
	}

	// The drawer's highlight swatches: the focused pair alone, as the row
	// menu's swatches highlight a selection.
	function highlightFocused(number) {
		if (!$focused) return;
		const id = String($focused.ID);
		highlightPairs({ pairs: [$focused], selection: { ids: [id] }, all: false, count: 1 }, number);
	}

	let drawer;
	const { runMenuAction, highlightPairs, openWebSocketStream } = createLedgerActions({
		toastStore,
		modalStore,
		isDrawerOpen: () => drawerOpen,
		showInDrawer,
		openText: (id, side) => drawer?.textFor(id, side) ?? "",
	});

	const { ledgerMenu, drawerMenu, websocketDrawerMenuItem, drawerHandlers } = createLedgerMenus({
		modalStore,
		toastStore,
		table: () => table,
		dock: () => dock,
		sitemapFind: () => sitemapFind,
		toolbar: () => toolbar,
		isDrawerOpen: () => drawerOpen,
		selectAndReveal,
		runShortcut: (actionId) => rowMenu?.runShortcut(actionId),
		openRowMenuAtFocus: () => rowMenu?.openRowMenuAtFocus(),
		toggleDrawerPane,
		toggleDrawerRender,
		openWebSocketStream,
	});


	// Every Ledger action stays registered; the drawer-closed, drawer-open and
	// WebSocket-upgrade menu contexts decide which ones a key reaches.
	useMenuActions([...ledgerMenu, websocketDrawerMenuItem, ...drawerMenu]);
	// The menu lists the actions of the drawer's current state, grouped as
	// the catalog says, then the Marasi section.
	$: menuOptions = (
		!$drawerKeys.open
			? ledgerMenu
			: canOpenDrawerMessages($drawerKeys.meta)
				? [websocketDrawerMenuItem, ...drawerMenu]
				: drawerMenu
	);


	// Puts `text` in the query box and runs it at once, or returns to the
	// live view when it is blank: a sitemap choice (choosing a node narrows
	// to it, again removes it, the eye-off button leaves it out) or a saved
	// query the menu chose.
	function applyQuery(text) {
		if (!text.trim()) return ledgerStore.clearQuery();
		ledgerStore.setQueryText(text);
		ledgerStore.runQuery(text);
	}

	// The matched_in lanes picked in the facets above the table; a new query starts with none.
	let pickedLanes = new Set();
	$: $ranQuery, (pickedLanes = new Set());
	$: matchedResults = $rowsMeta.hasMatches;
</script>

<svelte:window on:keydown={onWindowKeydown} />
<MarasiMenu paletteTier="page" pageName="Ledger" pageEntries={menuOptions} />

<div class="ledger-page relative flex h-full min-h-0 overflow-hidden">
	<Dock
		bind:this={dock}
		state={ledgerStore.dockState}
		limits={LEDGER_DOCK}
		stripLabel={stripLabel(sitemapNode)}
		expandLabel="Show the sitemap"
		searchLabel="Search the sitemap"
		collapseLabel="Collapse the sitemap"
		searchInput={sitemapFind}
	>
		<LedgerSitemap
			store={sitemapStore}
			activeNode={sitemapNode}
			queryText={$queryText}
			bind:findInput={sitemapFind}
			on:choose={(e) => applyQuery(chooseSitemapNode($queryText, e.detail))}
			on:exclude={(e) => applyQuery(excludeSitemapNode($queryText, e.detail))}
			on:toggleInScope={() => applyQuery(toggleQueryTerm($queryText, "in_scope = true"))}
			on:menu={(e) => sitemapMenu?.openMenu(e.detail)}
		/>
	</Dock>

	<div class="flex min-w-0 flex-1 flex-col">
		<LedgerToolbar bind:this={toolbar} {ghostRows} {columnsSqueezed} on:apply={(e) => applyQuery(e.detail)} />

		{#if matchedResults}
			<MatchedFacets
				rows={$rows}
				picked={pickedLanes}
				total={$results.count?.count ?? null}
				whole={$results.count?.matchedIn ?? null}
				indexComplete={$results.count?.indexComplete ?? true}
				on:pick={(e) => (pickedLanes = togglePicked(pickedLanes, e.detail))}
				on:clear={() => (pickedLanes = new Set())}
			/>
		{/if}
		<!-- The table, and the drawer below it while a pair is selected. -->
		<div class="relative flex min-h-0 flex-1 flex-col overflow-hidden" bind:this={tableArea}>
			{#if !(drawerOpen && $drawerLayout.maximised)}
				<div
					bind:this={tableBoxEl}
					class="relative min-h-0"
					style="flex: {drawerOpen ? 1 - $drawerLayout.split : 1} 1 0"
				>
					<LedgerTable
						bind:this={table}
						drawerBelow={drawerOpen}
						resizing={drawerResizing}
						rows={$rows}
						rowIndexMap={$rowIndexMap}
						rowsMeta={$rowsMeta}
						{pickedLanes}
						focusId={focusID}
						selectedIds={$selection.ids}
						palette={$highlightPalette}
						sort={$sort}
						pinTop={$newKind === "top" && !$results.hasBefore}
						resetKey={$results.reset}
						ghost={ghostRows}
						bind:squeezed={columnsSqueezed}
						resultsKey={$ranQuery}
						on:columns={(e) => toolbar?.openColumns(e.detail)}
						on:click={(e) => ledgerStore.clickRow(e.detail.id, e.detail)}
						on:sweepstart={(e) => ledgerStore.startSweep(e.detail)}
						on:sweep={(e) => ledgerStore.sweepTo(e.detail)}
						on:sweepend={() => ledgerStore.endSweep()}
						on:step={(e) => ledgerStore.stepSelection(e.detail.step, { extend: e.detail.extend })}
						on:selectall={() => ledgerStore.selectAll()}
						on:menukey={() => rowMenu.openRowMenuAtFocus()}
						on:viewport={(e) => {
							inView = e.detail;
							ledgerStore.setViewport(e.detail);
						}}
						on:sort={(e) => ledgerStore.sortBy(e.detail)}
						on:menu={(e) => {
							const { row, event, column } = e.detail;
							const target = rowMenuTarget(get(ledgerStore), row.ID);
							rowMenu.openRowMenu(event.clientX, event.clientY, target, { column, clicked: row });
						}}
					/>
					{#if noTraffic}
						<LedgerEmpty
							proxy={proxyAddress($homeStore.listener, $connectionStore.connection)}
							listenerBusy={$homeStore.listenerBusy}
							mobile={$mobile}
							on:startListener={() => startListener(toastStore)}
							on:startChrome={() => startChrome().catch(chromeError(toastStore, "Error starting Chrome"))}
							on:otherClient={() => goToRoute("/")}
						/>
					{/if}
				</div>
			{/if}
			{#if drawerOpen}
				<!-- The red top line is drawn over the drawer, in the drawer's own
				     stacking context, rather than as a border: CodeMirror's sticky
				     gutters are composited layers (z-index 200) that WebKit's elastic
				     scrolling could paint over a border, and a border also made the
				     page a pixel taller than its box. -->
				<!-- On mobile, maximised fills the screen (app.css, .mobile-fullscreen).
				     It is a sheet there: a swipe down outside the editors and fields
				     closes it (swipeToClose.js; data-sheet-header 0, so the editors'
				     top lines don't count as its header). Maximised, it is a step
				     (data-sheet-step): the swipe takes it back to its split. -->
				<div
					bind:this={drawerBoxEl}
					class="relative isolate min-h-0 {$mobile ? 'ledger-drawer-sheet' : ''}"
					data-sheet-header={$mobile ? 0 : undefined}
					data-sheet-step={$mobile && $drawerLayout.maximised ? "" : undefined}
					class:mobile-fullscreen={$mobile && $drawerLayout.maximised}
					class:mobile-fullscreen-ledger={$mobile && $drawerLayout.maximised}
					style="flex: {$drawerLayout.maximised ? 1 : $drawerLayout.split} 1 0"
					use:pairMenu={() => rowMenu?.editorMenu()}
				>
					{#if !$drawerLayout.maximised}
						<!-- The handle takes no room: it straddles the drawer's top edge
						     and rides along with drawerBoxEl during GPU-composited drag. -->
						<!-- svelte-ignore a11y-no-static-element-interactions -->
						<div
							class="ledger-drawer-resize resize-handle resize-handle-row absolute inset-x-0 -top-1 z-[301] h-2 cursor-row-resize"
							class:resizing={drawerResizing}
							title="Drag to resize the drawer"
							on:pointerdown={startDrawerResize}
						></div>
					{/if}
					{#if !$drawerLayout.maximised && !focusHighlight}
						<div
							class="ledger-drawer-edge pointer-events-none absolute inset-x-0 top-0 z-[300] h-px bg-primary-500"
							aria-hidden="true"
						></div>
					{/if}
					<LedgerDrawer
						bind:this={drawer}
						store={ledgerStore}
						pair={$focused}
						number={focusNumber}
						incomingResponse={$selection.incomingResponse}
						maximised={$drawerLayout.maximised}
						leftExpanded={$drawerLayout.leftExpanded}
						rightExpanded={$drawerLayout.rightExpanded}
						bind:pane={drawerPane}
						bind:responseMode={drawerResponseMode}
						highlight={focusHighlight}
						palette={$highlightPalette}
						findings={focusedFindings}
						testCases={focusedTestCases}
						canOpenStream={canOpenDrawerMessages($drawerKeys.meta)}
						query={$ranQuery}
						on:step={(e) => ledgerStore.stepSelection(e.detail)}
						on:maximise={() => ledgerStore.toggleDrawerMaximised()}
						on:close={closeDrawer}
						on:expandLeft={(e) => ledgerStore.setDrawerLeftExpanded(e.detail)}
						on:expandRight={(e) => ledgerStore.setDrawerRightExpanded(e.detail)}
						on:action={(e) => (drawerHandlers.get(e.detail) ?? (() => menuDispatcher.run(e.detail)))()}
						on:highlight={(e) => highlightFocused(e.detail)}
					/>
				</div>
			{/if}
			{#if $newLabel && !(drawerOpen && $drawerLayout.maximised)}
				<div class="pointer-events-none absolute left-0 right-0 top-8 z-20 flex justify-center">
					<!-- The page colour behind the button keeps light mode's see-through
					     primary variant readable over the rows. A flex box, so it is
					     exactly the button's size (a block took the 24px line height). -->
					<div class="pointer-events-auto flex bg-surface-50 shadow-lg dark:bg-surface-900">
						{#if $newKind === "top"}
							<button
								id="ledgerNewMatches"
								type="button"
								class="btn btn-sm rounded-none py-0.5 text-xs {primary}"
								title="Back to the top"
								on:click={showNewAtTop}
							>
								{$newLabel}
							</button>
						{:else}
							<button
								id="ledgerNewMatches"
								type="button"
								class="btn btn-sm rounded-none py-0.5 text-xs {primary}"
								title="Show them, keeping your place"
								on:click={() => ledgerStore.showNewMatches()}
							>
								{$newLabel} · Show
							</button>
						{/if}
					</div>
				</div>
			{/if}
		</div>

		<!-- Status bar. It clips: its 24px text lines sat 0.5px past its 23px
		     inside, which made the page scrollable by a pixel (opening the note
		     pane scrolled it). It is positioned above the table area: the
		     drawer is a positioned stacking context (relative isolate), which
		     paints after a static block, so whatever the drawer drew past its
		     box (a sheet dragged down, a web view's overscroll, a render
		     frame) covered the status line. -->
		<div
			class="ledger-status relative z-10 flex h-6 flex-none items-center gap-4 overflow-hidden border-t border-surface-300-600-token bg-surface-100 px-3 text-2xs tabular-nums dark:bg-surface-800"
		>
			<span id="ledgerCount" class="text-dim-80"
				>{#if ghostRows}Querying Marasi…{:else}{$statusCount}{#if position}<span id="ledgerPosition" class="text-dim-70"
							>{` · ${position}`}</span
						>{/if}{/if}</span
			>
			{#if $hiddenCount}
				<span class="text-dim-60">{$hiddenCount.toLocaleString()} hidden by type</span>
			{/if}
			{#if drawerOpen}
				<span id="ledgerSelectionCount" class="text-primary-500">
					{#if $allLabel}
						{$allLabel}
					{:else if selectedCount === 1}
						Request {focusNumber} selected
					{:else}
						{selectedCount.toLocaleString()} selected
					{/if}
				</span>
				<button
					id="ledgerClearSelection"
					class="-ml-3 flex h-4 w-4 items-center justify-center text-dim-60 hover:bg-surface-200-700-token hover:text-dim-100"
					title="Clear the selection and close the drawer (Esc)"
					aria-label="Clear the selection"
					on:click={closeDrawer}><X size={11} /></button
				>
			{/if}
		</div>
	</div>
</div>

<LedgerRowMenu
	bind:this={rowMenu}
	{table}
	{tableArea}
	{drawerOpen}
	{focusID}
	{runMenuAction}
/>

<LedgerSitemapMenu
	bind:this={sitemapMenu}
	store={sitemapStore}
	activeNode={sitemapNode}
	queryText={$queryText}
	on:choose={(e) => applyQuery(chooseSitemapNode($queryText, e.detail))}
	on:exclude={(e) => applyQuery(excludeSitemapNode($queryText, e.detail))}
/>

<style>
	/* The mobile layout (html.mobile, lib/platform.js). The selectors are
	   global, as app.css's shared mobile rules are, so they weigh the same
	   against Skeleton's and Tailwind's classes. */
	/* The mobile Ledger's status line stays one line, its count shortening, and
	   the drawer's rail scrolls when its buttons outgrow a short drawer. */
	:global(html.mobile .ledger-status > span) {
		white-space: nowrap;
	}
	:global(html.mobile .ledger-status #ledgerCount) {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	/* Wider than 40rem the app rail replaces the bottom bar, and the page runs
	   under the home indicator (the frame drops its bottom inset,
	   +layout.svelte), so the status line is the page's bottom edge: it grows
	   by the inset and keeps its text above it. Under 40rem the bottom bar
	   below the page holds the inset. */
	@media (min-width: 40.0625rem) {
		:global(html.mobile .ledger-status) {
			height: calc(1.5rem + var(--safe-bottom));
			padding-bottom: var(--safe-bottom);
		}
	}
</style>

<script>
	// The Launchpad file tree: one scroll container, sticky launchpad rows,
	// each list in entry order, windowed to its last entries.
	// Row building lives in treeRows.js; this component only renders.
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { afterUpdate, onDestroy, tick } from "svelte";
	import { ArrowDown, Ban, ChevronDown, CircleAlert, Eye, EyeOff, Globe, LoaderCircle, ChevronRight, ChevronsDownUp, ChevronsUpDown, Folder, FolderOpen, Layers, Plus } from "lucide-svelte";
	import { layoutAreas } from "../../stores/workspaceLayoutStore.js";
	import { advancedShown, connectionsOf, isDraftDirty, isEntrySelected, launchpadHostsSupported, launchOf, newestEntryOf, pendingEntryIds, selectedEntryIds } from "../../stores/launchpadStore";
	import { entryRows, groupLaunchpadsByHost, hostGroupId, launchpadHostsMeta, launchpadSummary, searchLaunchpads, STEP, WINDOW } from "./treeRows.js";
	import { mismatchedHostLabel } from "./hosts.js";
	import { effectiveLaunchpadGroup, groupMenuModel, isGroupingActive } from "./groupMenu.js";
	import { dropTarget, moveRefusal } from "./entryMove.js";
	import { jumpTarget } from "./jumpTarget.js";
	import { autoExpand, collapseAll, expandAll, isHostGroupOpen, revealEntry, revealLaunchpad } from "./treeExpansion.js";
	import { COMPARE_SIDES, compareSideOf } from "./compare.js";
	import { entryLabel, entryLengthText, entryMethodText, entryStatusText, entryTimeText, isRawEntry, launchEndText, primaryVariant, shortTime, statusClass } from "./format.js";
	import DockHeader from "../dock/DockHeader.svelte";
	import { reveal } from "../dock/dock.js";
	import ConnectionList from "./ConnectionList.svelte";
	import { phoneWidth } from "../platform.js";

	export let store;
	export let pickEntry;
	// The page's Move ({ sourceId, targetId, ids, before }): the store's
	// moveEntries plus its toasts. Resolves to { moved, refused }.
	export let moveEntries;
	// The page's rename (launchpadId, entryId, name): the store's plus its toasts.
	export let renameEntry;
	// Opens the entry context menu at (x, y) for the Entry selection.
	export let openEntryMenu = () => {};
	// Opens the launchpad context menu at (x, y) for launchpad `id`.
	export let openLaunchpadMenu = () => {};
	// The launchpad the launchpad menu is open for, whose row is outlined;
	// null while it is shut.
	export let menuLaunchpadId = null;
	export let searchInput = null;
	/** { reconnect, disconnect }: a launch connection's, each with its toasts. */
	export let connectionActions;

	let expanded = {};
	let shownByList = {};
	let openGroups = {};
	let openHostGroups = {};
	let creating = false;
	let newName = "";
	let newNameInput;

	$: primary = primaryVariant($modeCurrent);
	// The dock's auto-hide and grouping choices, persisted app-wide.
	const dockState = layoutAreas.launchpad_dock;
	$: state = $store;
	$: autoHide = $dockState.autoHide;
	$: groupLaunchpads = $dockState.groupLaunchpads;
	$: groupEntries = $dockState.groupEntries;
	$: hostsSupported = launchpadHostsSupported(state);
	$: effectiveGroupLaunchpads = effectiveLaunchpadGroup(groupLaunchpads, hostsSupported);
	$: hostGrouped = effectiveGroupLaunchpads === "host";
	$: entriesGrouped = groupEntries !== "none";
	$: groupingActive = isGroupingActive({ groupLaunchpads: effectiveGroupLaunchpads, groupEntries });
	$: groupMenu = groupMenuModel({
		groupLaunchpads: effectiveGroupLaunchpads,
		groupEntries,
		hostsSupported,
		onLaunchpadsChange: (value) => dockState.set({ groupLaunchpads: value }),
		onEntriesChange: (value) => dockState.set({ groupEntries: value }),
	});
	// Memoize searchLaunchpads on only the fields it reads so typing in the
	// draft editor does not re-filter all launchpads on every keystroke.
	let lastSearchInputs = null;
	let results = [];
	$: {
		const { launchpads, entriesByLaunchpad, search, entrySearch: es } = state;
		if (
			!lastSearchInputs ||
			lastSearchInputs.launchpads !== launchpads ||
			lastSearchInputs.entriesByLaunchpad !== entriesByLaunchpad ||
			lastSearchInputs.search !== search ||
			lastSearchInputs.es !== es
		) {
			lastSearchInputs = { launchpads, entriesByLaunchpad, search, es };
			results = searchLaunchpads(state);
		}
	}
	$: searching = state.search.trim().length > 0;
	$: displayGroups = hostGrouped
		? groupLaunchpadsByHost(results)
		: [{ id: null, host: null, label: "", noHost: false, items: results, count: results.length }];
	$: selectedLaunchpadId = state.selectedLaunchpadId;
	$: compare = state.compare;
	$: entrySearch = state.entrySearch;

	// Pre-index pending launches by launchpad ID and selected entry IDs in a
	// Set once per change, avoiding O(L * launches) and O(E * S) scans in each row.
	let lastLaunchesRef = null;
	let launchingPads = new Set();
	$: if (state.launchesById !== lastLaunchesRef) {
		lastLaunchesRef = state.launchesById;
		launchingPads = new Set(
			Object.values(state.launchesById)
				.filter((l) => l.Status === "pending")
				.map((l) => l.LaunchpadID),
		);
	}
	let lastSelectionRef = null;
	let selectedEntrySet = new Set();
	let selectedEntryPadId = null;
	$: if (state.entrySelection !== lastSelectionRef) {
		lastSelectionRef = state.entrySelection;
		selectedEntryPadId = state.entrySelection.launchpadId;
		selectedEntrySet = new Set(state.entrySelection.ids);
	}
	// Entry lists load when a launchpad opens (expanded, Expand all, or
	// listed by a search); the tree's counts come from Marasi's summary.
	let requested = new Set();
	let requestedVersion = null;
	$: {
		if (requestedVersion !== state.projectStateVersion) {
			requested = new Set();
			requestedVersion = state.projectStateVersion;
		}
		for (const { launchpad } of results) {
			const id = launchpad.ID;
			const hostVisible = !hostGrouped || isHostGroupOpen(openHostGroups, hostGroupId(launchpad), { searching });
			if (!hostVisible || !(searching || expanded[id]) || state.entriesByLaunchpad[id] !== undefined || requested.has(id)) continue;
			requested.add(id);
			store.loadEntries(id);
		}
	}
	$: {
		const next = autoExpand(expanded, selectedLaunchpadId);
		if (next !== expanded) expanded = next;
	}
	// When a new launch in the open launchpad arrives and is selected (and once
	// its response lands), reveal its enclosing host group, launchpad, and entry
	// folders so navigation never lands on a hidden row.
	let followedVersion = null;
	let followedLaunchpad = undefined;
	let followedLaunch = undefined;
	let revealedLaunch = undefined;
	let revealedLaunchAnswered = false;
	$: {
		const latest = selectedLaunchpadId ? state.latestLaunchByLaunchpad[selectedLaunchpadId] : undefined;
		if (state.projectStateVersion !== followedVersion || selectedLaunchpadId !== followedLaunchpad) {
			followedVersion = state.projectStateVersion;
			followedLaunchpad = selectedLaunchpadId;
			followedLaunch = latest;
			revealedLaunch = latest;
			revealedLaunchAnswered = true;
		} else if (latest && latest !== followedLaunch) {
			followedLaunch = latest;
			revealedLaunchAnswered = false;
		}
		if (selectedLaunchpadId && followedLaunch && state.selectedEntryByLaunchpad[selectedLaunchpadId] === followedLaunch) {
			const entry = (state.entriesByLaunchpad[selectedLaunchpadId] || []).find((item) => item.ID === followedLaunch);
			if (entry) {
				const answered = entry.StatusCode > 0 || Boolean(entry.RespondedAt);
				if (followedLaunch !== revealedLaunch || (answered && !revealedLaunchAnswered)) {
					revealedLaunch = followedLaunch;
					revealedLaunchAnswered = answered;
					showEntry(selectedLaunchpadId, followedLaunch);
				}
			}
		}
	}
	function setAll(result) {
		expanded = result.expanded;
		openGroups = result.openGroups;
		if (result.openHostGroups) openHostGroups = result.openHostGroups;
	}
	// An entry's live launch outcome, or its stored one; decides its status folder.
	$: launchFor = (entry) => launchOf(state, entry.ID, entry);
	const openAll = () =>
		setAll(expandAll({ ...state, groupLaunchpads: effectiveGroupLaunchpads, groupEntries, openGroups, openHostGroups, launchFor }));
	const closeAll = () =>
		setAll(collapseAll({ ...state, groupLaunchpads: effectiveGroupLaunchpads, groupEntries, openGroups, openHostGroups, launchFor }));

	export function startCreate() {
		creating = true;
		newName = "";
		queueMicrotask(() => newNameInput?.focus());
	}
	async function finishCreate() {
		const name = newName.trim();
		if (!creating) return;
		creating = false;
		newName = "";
		if (name) {
			const id = await store.createLaunchpad({ name });
			if (id) await showLaunchpad(id);
		}
	}

	const showMore = (list) =>
		(shownByList = { ...shownByList, [list]: (shownByList[list] ?? WINDOW) + STEP });
	const showAll = (list, total) => (shownByList = { ...shownByList, [list]: total });
	const rowKey = (row) =>
		row.kind === "entry" ? row.entry.ID : row.kind === "group" ? row.id : `more:${row.list}`;
	// Vertical guide positions and left padding for arbitrary folder nesting.
	const guideOffsets = (depth) =>
		Array.from({ length: Math.max(0, depth) }, (_, i) => (i === 0 ? "1.15rem" : `${1.4 + i}rem`));
	const entryIndent = (depth) => `${0.75 + Math.max(1, depth)}rem`;
	const groupIndent = (depth) => `${1 + Math.max(1, depth)}rem`;

	// Entry selection: a plain click selects one entry and seeds the draft
	// (the page's pickEntry), ⌘/Ctrl toggles and ⇧ selects a range. Grouped
	// or searching, a range covers only the rows shown. The click focuses the
	// tree, where ⌘A and Esc work: WebKit does not focus a clicked button.
	function clickEntry(event, launchpadId, entryId, rows) {
		if (suppressClick) return;
		scroller?.focus({ preventScroll: true });
		if (event.metaKey || event.ctrlKey) return store.toggleEntry(launchpadId, entryId);
		if (event.shiftKey) {
			const shown = entriesGrouped || searching ? rows.filter((row) => row.kind === "entry").map((row) => row.entry.ID) : null;
			return store.extendEntrySelection(launchpadId, entryId, shown);
		}
		pickEntry(launchpadId, entryId);
	}
	// A double-click edits the entry's name in its row. Enter or leaving the
	// field saves, Esc doesn't. { launchpadId, entryId, name }
	let renaming = null;
	function startRename(event, launchpadId, entry) {
		if (event.metaKey || event.ctrlKey || event.shiftKey || compare?.launchpadId === launchpadId) return;
		// Another entry over an unsaved draft: the first click is asking about it.
		if (isDraftDirty(state, launchpadId) && state.draftsByLaunchpad[launchpadId].seededFrom !== entry.ID) return;
		renaming = { launchpadId, entryId: entry.ID, name: entryLabel(entry) };
	}
	function finishRename() {
		if (!renaming) return;
		const { launchpadId, entryId, name } = renaming;
		renaming = null;
		renameEntry(launchpadId, entryId, name);
	}
	function onRenameKeydown(event) {
		if (event.key !== "Enter" && event.key !== "Escape") return;
		// Enter also ends an input method's composition, which isn't a save.
		if (event.isComposing) return;
		event.preventDefault();
		event.stopPropagation();
		if (event.key === "Enter") finishRename();
		else renaming = null;
		focus();
	}
	function focusName(input) {
		input.focus({ preventScroll: true });
		input.select();
	}
	// A right-click acts on the Entry selection; outside it, the entry
	// becomes the selection. The draft is not reseeded.
	function rightClickEntry(event, launchpadId, entryId) {
		scroller?.focus({ preventScroll: true });
		if (!isEntrySelected(state, launchpadId, entryId)) store.selectOnlyEntry(launchpadId, entryId);
		openEntryMenu(event.clientX, event.clientY);
	}
	// A right-click on a launchpad row selects nothing.
	function rightClickLaunchpad(event, launchpadId) {
		scroller?.focus({ preventScroll: true });
		openLaunchpadMenu(launchpadId, event.clientX, event.clientY);
	}
	/** Focuses the tree, where its shortcuts work. */
	export function focus() {
		scroller?.focus({ preventScroll: true });
	}
	// Esc is the page's key (gate.js), so the tree collapses the selection
	// itself; with one entry selected, Esc goes on to the page (closing compare).
	function onTreeKeydown(event) {
		if (event.key !== "Escape" || event.defaultPrevented || state.entrySelection.ids.length < 2) return;
		event.preventDefault();
		store.collapseEntrySelection();
	}

	// Drag and drop (spec: Drag and drop). Pointer events, not HTML5 drag and
	// drop, which Wails owns for file drops. A press becomes a drag after
	// DRAG_START px, so a plain click still selects. Where a drop lands and
	// why it is refused come from entryMove.js; the pill shows the reason.
	const DRAG_START = 5;
	const EDGE = 36;
	const SCROLL_STEP = 8;
	const HOVER_EXPAND_MS = 600;
	// { from, entryId, startX, startY, x, y, active, ids, target, refused }
	let drag = null;
	let suppressClick = false;
	let scrollFrame = null;
	let hoverTimer = null;
	let hoverKey = null;

	function pressEntry(event, launchpadId, entryId) {
		if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
		drag = { from: launchpadId, entryId, startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY, active: false, ids: [], target: null, refused: null };
	}

	// Dragging a selected entry drags the whole Entry selection in entry
	// order; an unselected one drags alone and becomes the selection.
	function startDrag() {
		const selected = isEntrySelected(state, drag.from, drag.entryId);
		if (!selected) store.selectOnlyEntry(drag.from, drag.entryId);
		drag = { ...drag, active: true, ids: selected ? selectedEntryIds(state) : [drag.entryId] };
		scrollFrame = requestAnimationFrame(autoScroll);
	}

	const entryIds = (launchpadId) => (state.entriesByLaunchpad[launchpadId] || []).map((entry) => entry.ID);

	// The row under the pointer, as dropTarget reads it.
	function hitAt(x, y) {
		const node = document.elementFromPoint(x, y)?.closest("[data-drop]");
		if (!node || !scroller?.contains(node)) return null;
		if (node.dataset.drop === "host-group") return { kind: "host-group", hostGroupId: node.dataset.dropHostGroup };
		const launchpadId = node.dataset.dropLaunchpad;
		if (node.dataset.drop === "launchpad") return { kind: "launchpad", launchpadId };
		const rect = node.getBoundingClientRect();
		return { kind: "entry", launchpadId, entryId: node.dataset.entry, top: rect.top, height: rect.height };
	}

	// Re-reads the target under the pointer; also run while auto-scrolling.
	function aim() {
		const hit = hitAt(drag.x, drag.y);
		if (hit?.kind === "host-group" && !searching && !isHostGroupOpen(openHostGroups, hit.hostGroupId)) {
			hoverToExpand({ kind: "host-group", id: hit.hostGroupId });
		} else if (hit?.kind === "launchpad" && !expanded[hit.launchpadId] && !searching) {
			hoverToExpand({ kind: "launchpad", id: hit.launchpadId });
		} else {
			hoverToExpand(null);
		}
		const target = hit && dropTarget({ hit, pointerY: drag.y, order: entryIds(hit.launchpadId), moving: drag.ids });
		const refused =
			target &&
			moveRefusal({
				sourceId: drag.from,
				ids: drag.ids,
				target,
				targetName: state.launchpads.find((launchpad) => launchpad.ID === target.launchpadId)?.Name ?? "",
				targetIds: state.entriesByLaunchpad[target.launchpadId] ? entryIds(target.launchpadId) : null,
				pendingIds: pendingEntryIds(state, drag.from, drag.ids),
				groupEntries,
				searching,
			});
		drag = { ...drag, target, refused };
	}

	// Hovering a collapsed host group or launchpad row opens it after a moment.
	function hoverToExpand(next) {
		const key = next ? `${next.kind}:${next.id}` : null;
		if (key === hoverKey) return;
		clearTimeout(hoverTimer);
		hoverKey = key;
		if (!next) return;
		hoverTimer = setTimeout(() => {
			if (next.kind === "host-group") {
				openHostGroups = { ...openHostGroups, [next.id]: true };
			} else {
				expanded = { ...expanded, [next.id]: true };
			}
		}, HOVER_EXPAND_MS);
	}

	function autoScroll() {
		if (!drag?.active) return;
		const box = scroller.getBoundingClientRect();
		const step = drag.y < box.top + EDGE ? -SCROLL_STEP : drag.y > box.bottom - EDGE ? SCROLL_STEP : 0;
		if (step) {
			scroller.scrollTop += step;
			aim();
		}
		scrollFrame = requestAnimationFrame(autoScroll);
	}

	function onPointerMove(event) {
		if (!drag) return;
		drag.x = event.clientX;
		drag.y = event.clientY;
		if (!drag.active) {
			if (Math.hypot(drag.x - drag.startX, drag.y - drag.startY) < DRAG_START) return;
			startDrag();
		}
		aim();
	}

	async function onPointerUp() {
		if (!drag) return;
		const { active, from, ids, target, refused } = drag;
		endDrag();
		if (!active) return;
		// The click that ends a drag is not a selection click.
		suppressClick = true;
		setTimeout(() => (suppressClick = false));
		if (!target || refused) return;
		const { moved } = await moveEntries({ sourceId: from, targetId: target.launchpadId, ids, before: target.before });
		if (moved?.length) await showMoved(target.launchpadId, moved);
	}

	function endDrag() {
		drag = null;
		cancelAnimationFrame(scrollFrame);
		hoverToExpand(null);
	}

	function onDragKeydown(event) {
		if (event.key !== "Escape" || !drag?.active) return;
		event.preventDefault();
		event.stopPropagation();
		endDrag();
	}
	onDestroy(() => {
		if (jumpFrame) cancelAnimationFrame(jumpFrame);
		endDrag();
		delete document.body.dataset.launchpadDrag;
	});

	// After a move: the target opens, its window widens to the moved entries,
	// and the first scrolls into view.
	async function showMoved(launchpadId, moved) {
		const entries = state.entriesByLaunchpad[launchpadId] || [];
		const first = entries.findIndex((entry) => entry.ID === moved[0]);
		if (first >= 0 && !entriesGrouped) {
			const shown = Math.max(shownByList[launchpadId] ?? WINDOW, entries.length - first);
			shownByList = { ...shownByList, [launchpadId]: shown };
		}
		await showEntry(launchpadId, moved[0]);
	}

	$: dragging = drag?.active ? new Set(drag.ids) : new Set();
	// Where to draw the insertion line: { entryId, edge }, or the tinted row.
	$: dropLine = drag?.active && !drag.refused && drag.target?.via === "entry" ? drag.target.line : null;
	$: dropLaunchpad = drag?.active && drag.target?.via === "launchpad" ? drag.target.launchpadId : null;
	$: document.body.dataset.launchpadDrag = drag?.active ? (drag.refused ? "refused" : "move") : "";

	// Floating "End of …": measured when the tree's layout changes and on
	// scroll (rAF-coalesced) — never on unrelated store updates like typing
	// in the draft editor.
	let scroller;
	let jump = null;
	let lastJumpDeps = null;
	let jumpFrame = 0;
	function scheduleJump() {
		if (jumpFrame) return;
		jumpFrame = requestAnimationFrame(() => {
			jumpFrame = 0;
			updateJump();
		});
	}
	function updateJump() {
		if (!scroller) return;
		const box = scroller.getBoundingClientRect();
		// Every row except open (sticky) launchpad headers; rows outside a
		// list carry no data-list.
		const rows = [...scroller.querySelectorAll("[data-tree-row]")].map((node) => {
			const rect = node.getBoundingClientRect();
			return {
				list: node.dataset.list ?? null,
				label: node.dataset.label,
				last: node.dataset.last === "true",
				top: rect.top,
				bottom: rect.bottom,
			};
		});
		const next = jumpTarget(rows, { top: box.top, bottom: box.bottom });
		// Only assign on change; afterUpdate would otherwise loop.
		if (next?.list !== jump?.list || next?.label !== jump?.label) jump = next;
	}
	afterUpdate(() => {
		const deps = [state.launchpads, state.entriesByLaunchpad, state.entrySearch, expanded, openGroups, openHostGroups, shownByList, effectiveGroupLaunchpads, groupEntries, searching];
		if (lastJumpDeps && deps.every((v, i) => v === lastJumpDeps[i])) return;
		lastJumpDeps = deps;
		scheduleJump();
	});
	// Opens the enclosing host group and launchpad, and scrolls the launchpad into view.
	export async function showLaunchpad(launchpadId) {
		if (!launchpadId) return;
		setAll(
			revealLaunchpad(
				{
					expanded,
					openGroups,
					openHostGroups,
					launchpads: state.launchpads,
					groupLaunchpads: effectiveGroupLaunchpads,
				},
				launchpadId,
			),
		);
		await tick();
		scroller?.querySelector(`[data-launchpad="${CSS.escape(launchpadId)}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
	}
	// Opens the rows holding an entry (or its launchpad when entryId is null) and scrolls it into view.
	export async function showEntry(launchpadId, entryId) {
		if (!launchpadId) return;
		if (!entryId) return showLaunchpad(launchpadId);
		setAll(
			revealEntry(
				{
					expanded,
					openGroups,
					openHostGroups,
					launchpads: state.launchpads,
					entriesByLaunchpad: state.entriesByLaunchpad,
					groupLaunchpads: effectiveGroupLaunchpads,
					groupEntries,
					launchFor,
				},
				launchpadId,
				entryId,
			),
		);
		await tick();
		scroller?.querySelector(`[data-entry="${CSS.escape(entryId)}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
	}
	// The floating button only scrolls; it never changes the selection.
	function jumpToEnd() {
		if (!jump) return;
		const last = scroller.querySelector(`[data-list="${CSS.escape(jump.list)}"][data-last="true"]`);
		last?.scrollIntoView({ block: "end", behavior: "smooth" });
	}
</script>

<svelte:window on:pointermove={onPointerMove} on:pointerup={onPointerUp} on:pointercancel={endDrag} on:keydown|capture={onDragKeydown} />

<div class="flex h-full min-h-0 flex-col">
	<DockHeader
		title="Launchpads"
		count={state.launchpads.length}
		searchValue={state.search}
		searchPlaceholder="Search launchpads"
		onSearch={(value) => store.setSearch(value)}
		onSearchKeydown={(e) => e.key === "Escape" && store.setSearch("")}
		bind:searchInput
		actions={[{ label: "New launchpad", icon: Plus, compact: true, onClick: startCreate }]}
		tools={[
			{
				label: "Group",
				title: "Group launchpads and entries",
				icon: Layers,
				pressed: groupingActive,
				class: "lp-group-trigger",
				menu: groupMenu,
			},
			{
				label: "Auto-hide while editing",
				title: `Auto-hide while editing: ${autoHide ? "on" : "off"}`,
				icon: autoHide ? EyeOff : Eye,
				pressed: autoHide,
				onClick: () => dockState.set({ autoHide: !autoHide }),
			},
			{ label: "Expand all", icon: ChevronsUpDown, class: "lp-expand-all", onClick: openAll },
			{ label: "Collapse all", icon: ChevronsDownUp, class: "lp-collapse-all", onClick: closeAll },
		]}
	>
		<svelte:fragment slot="controls">
			{#if searching && entrySearch.status === "error"}
				<p class="lp-search-error text-xs text-error-500" role="alert">{entrySearch.error}</p>
			{:else if searching && entrySearch.status === "loading"}
				<p class="lp-search-status text-xs opacity-60">Searching entries…</p>
			{:else if searching && entrySearch.status === "idle"}
				<p class="lp-search-status text-xs opacity-60">Type 3 or more characters to search entries.</p>
			{/if}
			{#if creating}
				<input
					bind:this={newNameInput}
					class="input h-8 text-sm"
					placeholder="New launchpad name, Enter to create"
					aria-label="New launchpad name"
					bind:value={newName}
					on:keydown={(e) => {
						if (e.key === "Enter") finishCreate();
						if (e.key === "Escape") creating = false;
					}}
					on:blur={(e) => {
						// The Marasi menu (⌘K) borrows focus and hands it back on close.
						if (!e.relatedTarget?.closest?.("dialog")) finishCreate();
					}}
				/>
			{/if}
		</svelte:fragment>
	</DockHeader>

	<div class="relative min-h-0 flex-1">
		<!-- svelte-ignore a11y-no-noninteractive-tabindex a11y-no-static-element-interactions -->
		<div
			class="lp-scroll h-full overflow-y-auto pb-12 focus:outline-none"
			data-launchpad-tree
			tabindex="-1"
			bind:this={scroller}
			on:scroll={scheduleJump}
			on:keydown={onTreeKeydown}
		>
			{#if results.length === 0 && !(searching && entrySearch.status === "loading")}
				<p class="p-4 text-center text-sm opacity-60">
					{searching ? "No matching launchpads or entries" : "No launchpads yet"}
				</p>
			{/if}
			{#each displayGroups as hostGroup (hostGroup.id ?? "__flat__")}
				{@const hostOpen = !hostGrouped || isHostGroupOpen(openHostGroups, hostGroup.id, { searching })}
				{@const hostExtras = hostGroup.extraHosts ?? []}
				<div class={hostGrouped ? "lp-host-group" : undefined} data-host-group={hostGrouped ? hostGroup.id : undefined}>
					{#if hostGrouped}
						<button
							type="button"
							data-tree-row
							data-host-group-row={hostGroup.id}
							data-host-open={hostOpen ? "true" : "false"}
							data-drop="host-group"
							data-drop-host-group={hostGroup.id}
							aria-expanded={hostOpen}
							class="lp-host-row flex w-full items-center gap-1.5 border-l-2 py-1 pl-1.5 pr-3 text-left text-xs {hostOpen
								? 'border-tertiary-600 bg-tertiary-500/15 hover:bg-tertiary-500/20 dark:border-tertiary-400 dark:bg-tertiary-500/15 dark:hover:bg-tertiary-500/20'
								: 'border-transparent bg-surface-50 hover:bg-surface-100 dark:bg-surface-900 dark:hover:bg-surface-800'}"
							on:click={() => (openHostGroups = { ...openHostGroups, [hostGroup.id]: !hostOpen })}
						>
							<span class="flex-none {hostOpen ? 'text-tertiary-700 dark:text-tertiary-400' : 'text-dim-60'}">
								{#if hostOpen}<ChevronDown size={14} aria-hidden="true" />{:else}<ChevronRight size={14} aria-hidden="true" />{/if}
							</span>
							<Globe
								size={13}
								aria-hidden="true"
								class="flex-none {hostGroup.noHost ? 'text-dim-45' : hostOpen ? 'text-tertiary-700 dark:text-tertiary-400' : 'text-dim-60'}"
							/>
							<span
								class="flex min-w-0 flex-1 items-baseline gap-1.5 font-mono"
								title={hostExtras.length ? `${hostGroup.label} — also contains ${hostExtras.join(", ")}` : hostGroup.label}
							>
								<span
									class="min-w-0 truncate {hostGroup.noHost
										? 'italic text-dim-60'
										: hostOpen
											? 'font-semibold text-tertiary-900 dark:text-tertiary-300'
											: 'font-medium'}"
									translate={hostGroup.noHost ? undefined : "no"}
								>{hostGroup.label}</span>
								{#if hostExtras.length > 0}
									<span
										class="lp-host-extra flex-none text-2xs font-normal tabular-nums {hostOpen
											? 'text-tertiary-900/75 dark:text-tertiary-300/80'
											: 'text-dim-60'}"
										data-host-extra={hostExtras.length}
									>+ {hostExtras.length} more</span>
								{/if}
							</span>
							<span
								class="w-5 flex-none text-right text-3xs tabular-nums {hostOpen && !hostGroup.noHost ? 'text-tertiary-900/75 dark:text-tertiary-300/80' : 'text-dim-50'}"
								title="{hostGroup.count} {hostGroup.count === 1 ? 'launchpad' : 'launchpads'}"
							>{hostGroup.count}</span>
							<span class="w-7 flex-none"></span>
						</button>
					{/if}
					{#if hostOpen}
						<div class={hostGrouped ? "relative pl-2.5" : undefined}>
							{#if hostGrouped}
								<span class="pointer-events-none absolute bottom-0 left-[0.8rem] top-0 border-l border-tertiary-500/35"></span>
							{/if}
							{#each hostGroup.items as { launchpad, entries, matchedEntries, matchCount } (launchpad.ID)}
								{@const isSelected = launchpad.ID === selectedLaunchpadId}
								{@const open = searching || expanded[launchpad.ID]}
								{@const unseen = state.unseenByLaunchpad[launchpad.ID] || 0}
								{@const summary = launchpadSummary(launchpad)}
								{@const hostsMeta = launchpadHostsMeta(launchpad)}
								{@const newest = newestEntryOf(state, launchpad.ID)}
								{@const newestLaunch = newest ? launchOf(state, newest.ID, newest) : null}
								{@const pendingLaunch = launchingPads.has(launchpad.ID)}
								{@const awaiting = pendingLaunch || newestLaunch?.Status === "pending"}
								{@const selectedEntryId = state.selectedEntryByLaunchpad[launchpad.ID]}
								{@const rows = open
									? entryRows({
											launchpad,
											entries,
											matchedEntries,
											groupEntries,
											shownByList,
											openGroups,
											selectedEntryId,
											launchFor,
											hostGroupHost: hostGrouped && !hostGroup.noHost && groupEntries !== "url" ? hostGroup.host : null,
										})
									: []}
								{@const dropHere = dropLaunchpad === launchpad.ID}
								<div data-launchpad={launchpad.ID}>
									<div
										data-tree-row={open ? undefined : ""}
										data-drop="launchpad"
										data-drop-launchpad={launchpad.ID}
										class="lp-row flex items-center gap-1.5 border-l-2 pr-3 text-xs {open ? 'sticky top-0 z-10' : ''} {isSelected
											? 'border-primary-500 bg-surface-200 dark:bg-surface-700'
											: 'border-transparent bg-surface-50 hover:bg-surface-100 dark:bg-surface-900 dark:hover:bg-surface-800'} {dropHere
											? drag.refused
												? 'outline outline-2 -outline-offset-2 outline-error-500'
												: 'lp-drop-row'
											: menuLaunchpadId === launchpad.ID
												? 'outline outline-2 -outline-offset-2 outline-primary-500'
												: ''}"
										on:contextmenu|preventDefault={(event) => rightClickLaunchpad(event, launchpad.ID)}
									>
										<button
											class="py-1 pl-1.5 opacity-60 hover:opacity-100"
											aria-label={`${open ? "Collapse" : "Expand"} ${launchpad.Name}`}
											aria-expanded={!!open}
											on:click={() => (expanded = { ...expanded, [launchpad.ID]: !open })}
										>
											{#if open}<ChevronDown size={14} />{:else}<ChevronRight size={14} />{/if}
										</button>
										<button
											class="flex min-w-0 flex-1 items-center gap-2 py-1 text-left"
											aria-current={isSelected ? "true" : undefined}
											data-dock-pick
											on:click={() => store.selectLaunchpad(launchpad.ID)}
										>
											{#if open}
												<FolderOpen size={14} class="flex-none text-primary-500" />
											{:else}
												<Folder size={14} class="flex-none opacity-60" />
											{/if}
											<span class="truncate {isSelected ? 'font-bold' : ''}" title={launchpad.Description || launchpad.Name}
												>{launchpad.Name}</span
											>
											{#if hostGrouped && hostsMeta.extraHosts.length > 0}
												<span
													class="lp-multi-host inline-flex flex-none items-center text-tertiary-700 dark:text-tertiary-400"
													role="img"
													title={`Also hits ${hostsMeta.extraHosts.join(", ")}`}
													aria-label={`Also hits ${hostsMeta.extraHosts.join(", ")}`}
													data-multi-host={hostsMeta.extraHosts.length}
												>
													<Globe size={12} aria-hidden="true" />
												</span>
											{/if}
											{#if isDraftDirty(state, launchpad.ID)}
												<span class="h-1.5 w-1.5 flex-none rounded-full bg-warning-500" title="Unsaved draft"></span>
											{/if}
											{#if pendingLaunch}
												<span class="h-1.5 w-1.5 flex-none animate-pulse rounded-full bg-primary-500" title="Launching"></span>
											{/if}
										</button>
										{#if unseen}
											<span class="badge {primary} w-8 flex-none justify-center px-1 py-0 text-3xs tabular-nums" title="{unseen} new {unseen === 1 ? 'entry' : 'entries'}"
												>+{unseen}</span
											>
										{/if}
										<span class="w-5 flex-none text-right text-3xs tabular-nums opacity-50" title="Entries">{summary.count || ""}</span>
										{#if summary.lastStatus}
											<span
												class="w-7 flex-none text-right font-mono text-3xs {statusClass(summary.lastStatus)}"
												title="Last status">{summary.lastStatus}</span
											>
										{:else if summary.lastStatus === 0}
											<!-- No response code: in flight, or how the newest launch ended. -->
											<span class="flex w-7 flex-none justify-end text-3xs opacity-60" title="Last status">
												{#if awaiting}
													<LoaderCircle size={11} class="animate-spin" />
												{:else if newestLaunch?.Status === "cancelled"}
													<Ban size={11} />
												{:else if newestLaunch?.Status === "failed"}
													<CircleAlert size={11} class="text-error-500" />
												{:else}
													—
												{/if}
											</span>
										{/if}
									</div>

					{#if open}
						{#if matchedEntries}
							<p data-tree-row class="lp-match-count py-1 pl-7 text-xs opacity-60">
								{matchCount} matching {matchCount === 1 ? "entry" : "entries"}
							</p>
						{/if}
						{#if state.entriesByLaunchpad[launchpad.ID] === undefined}
							<p data-tree-row class="py-1 pl-7 text-xs opacity-50">Loading…</p>
						{:else if entries.length === 0}
							<p data-tree-row class="py-1 pl-7 text-xs opacity-50">Empty launchpad</p>
						{/if}
						{#each rows as row (rowKey(row))}
							{#if row.kind === "more"}
								{@const hiddenExtras = row.hiddenExtraHosts ?? []}
								<!-- Same columns as an entry row: ⋯ under the numbers, text under the path. -->
								<div
									data-tree-row
									data-list={row.list}
									class="lp-more relative flex items-center gap-2 border-y border-dashed border-surface-500/30 py-[3px] pr-3 text-2xs leading-4 {hiddenExtras.length
										? 'bg-tertiary-500/[0.08] dark:bg-tertiary-500/[0.10]'
										: ''}"
									style="padding-left: {entryIndent(row.depth)}"
								>
									{#each guideOffsets(row.depth) as left}
										<span class="absolute bottom-0 top-0 border-l border-surface-500/30" style="left: {left}"></span>
									{/each}
									<span class="w-9 flex-none text-right font-mono opacity-50">⋯</span>
									<span class="{hiddenExtras.length ? 'min-w-[3.5rem]' : 'min-w-0'} flex-1 truncate opacity-60"
										>{row.hidden} earlier {row.hidden === 1 ? "entry" : "entries"}</span
									>
									{#if hiddenExtras.length > 0}
										<span
											class="lp-more-hosts min-w-0 max-w-[6rem] flex-initial truncate border border-tertiary-600/40 bg-surface-50 px-1 py-0 font-mono text-3xs leading-tight tabular-nums text-tertiary-900 dark:border-tertiary-400/35 dark:bg-surface-900 dark:text-tertiary-300"
											title={`Earlier entries also hit ${hiddenExtras.map((item) => item.host).join(", ")}`}
											aria-label={`Earlier entries also hit ${hiddenExtras.map((item) => item.host).join(", ")}`}
											data-hidden-hosts={hiddenExtras.length}
											translate={hiddenExtras.length === 1 ? "no" : undefined}
										>{hiddenExtras.length === 1 ? hiddenExtras[0].label : `${hiddenExtras.length} hosts`}</span>
									{/if}
									<button class="flex-none text-primary-500 hover:underline" on:click={() => showMore(row.list)}>
										Show {Math.min(STEP, row.hidden)} more
									</button>
									{#if row.hidden > STEP}
										<button class="flex-none text-primary-500 hover:underline" on:click={() => showAll(row.list, row.total)}
											>Show all</button
										>
									{/if}
								</div>
							{:else if row.kind === "group"}
								<button
									data-tree-row
									data-list={row.open ? row.id : undefined}
									class="lp-group relative flex w-full items-center gap-1.5 py-1 pr-3 text-left text-xs hover:bg-surface-100 dark:hover:bg-surface-800"
									style="padding-left: {groupIndent(row.depth)}"
									title={row.mode === "url" ? row.key : undefined}
									aria-expanded={row.open}
									on:click={() => (openGroups = { ...openGroups, [row.id]: !row.open })}
								>
									{#each guideOffsets(row.depth) as left}
										<span class="absolute bottom-0 top-0 border-l border-surface-500/30" style="left: {left}"></span>
									{/each}
									{#if row.open}<ChevronDown size={12} aria-hidden="true" class="flex-none" />{:else}<ChevronRight size={12} aria-hidden="true" class="flex-none" />{/if}
									{#if row.open}<FolderOpen size={12} aria-hidden="true" class="flex-none text-dim-60" />{:else}<Folder size={12} aria-hidden="true" class="flex-none text-dim-60" />{/if}
									<span
										class="min-w-0 truncate font-mono {row.muted
											? 'text-dim-50'
											: row.mode === 'status'
												? statusClass(Number(row.key))
												: 'tabular-nums'}"
										title={row.mode === "url" ? undefined : (row.label ?? row.key)}
										translate={row.mode === "url" && !row.muted ? "no" : undefined}>{row.label ?? row.key}</span
									>
									<!-- In the count column, with the status column left empty. -->
									<span class="ml-auto flex-none tabular-nums text-dim-50">{row.count}</span>
									<span class="w-7 flex-none"></span>
								</button>
							{:else}
								{@const entry = row.entry}
								{@const inCompare = compare?.launchpadId === launchpad.ID}
								{@const active = isSelected && selectedEntryId === entry.ID && !inCompare}
								{@const picked = selectedEntryPadId === launchpad.ID && selectedEntrySet.has(entry.ID)}
								{@const side = inCompare ? compareSideOf(compare, entry.ID) : null}
								{@const launch = launchOf(state, entry.ID, entry)}
								{@const endText = launchEndText(launch)}
								{@const naming = renaming?.entryId === entry.ID && renaming.launchpadId === launchpad.ID}
								{@const mismatchHost = hostGrouped && !hostGroup.noHost && groupEntries !== "url" ? mismatchedHostLabel(entry.Host, hostGroup.host) : null}
								<!-- A button can't hold the name's field, so the row is a div meanwhile. -->
								<!-- svelte-ignore a11y-no-static-element-interactions -->
								<svelte:element
									this={naming ? "div" : "button"}
									class="lp-entry group relative flex w-full select-none items-center gap-2 py-[3px] pr-3 text-left font-mono text-2xs leading-4 {active
										? 'bg-primary-500/20'
										: picked
											? 'bg-primary-500/15'
											: mismatchHost
												? inCompare && compare.picking
													? 'bg-tertiary-500/[0.08] hover:bg-primary-500/15 dark:bg-tertiary-500/[0.10]'
													: 'bg-tertiary-500/[0.08] hover:bg-tertiary-500/[0.14] dark:bg-tertiary-500/[0.10] dark:hover:bg-tertiary-500/[0.16]'
												: inCompare && compare.picking
													? 'hover:bg-primary-500/15'
													: 'hover:bg-surface-100 dark:hover:bg-surface-800'} {dragging.has(entry.ID) ? 'opacity-35' : ''}"
									style="padding-left: {entryIndent(row.depth)}"
									data-selected={picked ? "true" : undefined}
									data-host-mismatch={mismatchHost ?? undefined}
									data-drop="entry"
									data-drop-launchpad={launchpad.ID}
									data-compare={side ? COMPARE_SIDES[side].label : undefined}
									title="#{row.index + 1} · pair #{entry.Number} · {entryMethodText(entry)} {entry.Host}{entry.Path} · {shortTime(entry.RequestedAt)}{entryTimeText(
										entry,
									)
										? ` · ${entryTimeText(entry)}`
										: ''}{endText ? ` · ${endText}` : ''}"
									data-launch={launch?.Status}
									aria-current={active ? "true" : undefined}
									data-entry={entry.ID}
									data-tree-row
									data-dock-pick
									data-list={row.list ?? undefined}
									data-last={row.last ? "true" : undefined}
									data-label={row.label}
									use:reveal={active}
									on:pointerdown={(event) => pressEntry(event, launchpad.ID, entry.ID)}
									on:click={(event) => clickEntry(event, launchpad.ID, entry.ID, rows)}
									on:dblclick={(event) => startRename(event, launchpad.ID, entry)}
									on:contextmenu|preventDefault={(event) => rightClickEntry(event, launchpad.ID, entry.ID)}
								>
									{#if picked}<span class="absolute bottom-0 left-0 top-0 w-[3px] bg-primary-500"></span>{/if}
									{#if dropLine?.entryId === entry.ID}
										<!-- The insertion line, with a dot where it starts. -->
										<span
											class="lp-drop-line pointer-events-none absolute left-8 right-2 z-10 h-[2px] bg-primary-500 {dropLine.edge === 'top'
												? '-top-[1px]'
												: '-bottom-[1px]'}"
										>
											<span
												class="absolute -left-1 -top-[3px] h-2 w-2 rounded-full border-2 border-primary-500 bg-surface-50 dark:bg-surface-900"
											></span>
										</span>
									{/if}
									{#each guideOffsets(row.depth) as left}
										<span class="absolute bottom-0 top-0 border-l border-surface-500/30" style="left: {left}"></span>
									{/each}
									<span class="flex w-6 flex-none items-center justify-end gap-1 opacity-60">
										{row.index + 1}
									</span>
									{#if isRawEntry(entry)}
										<span class="lp-entry-raw w-11 flex-none truncate text-primary-500" title="Raw launch">{entryMethodText(entry)}</span>
									{:else}
										<span class="w-11 flex-none opacity-60">{entryMethodText(entry)}</span>
									{/if}
									{#if naming}
										<input
											use:focusName
											class="lp-entry-name -mx-1 h-4 min-w-0 flex-1 select-text border-0 bg-surface-50 px-1 py-0 font-mono text-2xs leading-4 outline outline-1 outline-primary-500 focus:ring-0 dark:bg-surface-900"
											type="text"
											name="entry-name"
											aria-label="Entry name"
											placeholder={entry.Path}
											autocomplete="off"
											autocorrect="off"
											autocapitalize="off"
											spellcheck="false"
											bind:value={renaming.name}
											on:keydown={onRenameKeydown}
											on:blur={(event) => {
												// The Marasi menu (⌘K) borrows focus and hands it back on close.
												if (!event.relatedTarget?.closest?.("dialog")) finishRename();
											}}
											on:pointerdown|stopPropagation
											on:click|stopPropagation
											on:dblclick|stopPropagation
											on:contextmenu|stopPropagation
										/>
									{:else}
										<span class="{mismatchHost ? 'min-w-[3rem]' : 'min-w-0'} flex-1 truncate">{entryLabel(entry)}</span>
									{/if}
									{#if mismatchHost && !naming}
										<span
											class="lp-entry-host min-w-0 max-w-[7rem] flex-initial truncate border border-surface-500/30 bg-surface-50 px-1 py-0 font-mono text-3xs leading-tight text-dim-70 dark:bg-surface-900"
											title="Host: {entry.Host}"
											aria-label="Host {entry.Host}"
											translate="no"
										>{mismatchHost}</span>
									{/if}
									{#if side}
										<span class="{side === 'left' ? 'variant-filled-tertiary' : primary} flex-none px-1.5 text-3xs font-bold"
											>{COMPARE_SIDES[side].label}</span
										>
									{/if}
									{#if inCompare && compare.picking && !side}
										<span class="hidden flex-none text-3xs text-primary-500 group-hover:inline">
											as {COMPARE_SIDES[compare.picking].label}
										</span>
									{/if}
									<!-- Size, then status: the columns of the launchpad row's count and last status. -->
									<span class="-mr-0.5 w-9 flex-none text-right opacity-50">{entryLengthText(entry)}</span>
									{#if launch?.Status === "pending"}
										<span class="flex w-7 flex-none justify-end opacity-60" title="Launching">
											<LoaderCircle size={12} class="animate-spin" />
										</span>
									{:else if launch?.Status === "cancelled"}
										<span class="flex w-7 flex-none justify-end opacity-60" title={endText}>
											<Ban size={12} />
										</span>
									{:else if launch?.Status === "failed"}
										<span class="flex w-7 flex-none justify-end text-error-500" title={endText}>
											<CircleAlert size={12} />
										</span>
									{:else}
										<span class="w-7 flex-none text-right {statusClass(entry.StatusCode)}">{entryStatusText(entry, launch)}</span>
									{/if}
								</svelte:element>
							{/if}
									{/each}
								{/if}
							</div>
						{/each}
					</div>
				{/if}
			</div>
		{/each}
		</div>
		{#if jump}
			<!-- Opaque backing: the light-mode ghost variant is translucent. -->
			<div class="absolute bottom-3 left-1/2 z-20 max-w-[90%] -translate-x-1/2 bg-surface-50 shadow-lg dark:bg-surface-900">
				<button class="btn btn-sm {primary} w-full" title="Jump to the end of {jump.label}" on:click={jumpToEnd}>
					<ArrowDown size={14} />
					<span class="truncate">End of {jump.label}</span>
				</button>
			</div>
		{/if}
	</div>

	{#if advancedShown(state) && !$phoneWidth && state.connections.length}
		<!-- The project's, not a launchpad's: any launchpad can use any of them. -->
		<section class="lp-connections flex max-h-[35%] flex-none flex-col border-t border-surface-500/30 bg-surface-50 text-xs dark:bg-surface-900" aria-label="Launch connections">
			<h3 class="flex h-7 flex-none items-center gap-2 px-3 text-sm font-bold">Launch connections <span class="font-normal opacity-50">{state.connections.length}</span></h3>
			<div class="lp-scroll min-h-0 overflow-y-auto pb-1">
				<ConnectionList
					{store}
					launchpadId={selectedLaunchpadId}
					connections={{ ...connectionsOf(state, selectedLaunchpadId), actions: connectionActions }}
				/>
			</div>
		</section>
	{/if}
</div>

{#if drag?.active}
	<!-- The pill: how many entries move, and why a drop here is refused. -->
	<div
		class="lp-drag-pill pointer-events-none fixed z-50 flex items-center gap-1.5 border px-2 py-1 text-xs shadow-xl bg-surface-100-800-token {drag.refused
			? 'border-error-500 text-error-500'
			: 'border-primary-500'}"
		style="left: {drag.x + 14}px; top: {drag.y + 10}px"
	>
		{#if drag.refused}<Ban size={12} />{/if}
		<span class="font-bold">{drag.ids.length} {drag.ids.length === 1 ? "entry" : "entries"}</span>
		{#if drag.refused}<span>· {drag.refused}</span>{/if}
	</div>
{/if}

<style>
	/* While dragging, the drag's cursor shows wherever the pointer goes. */
	:global(body[data-launchpad-drag="move"] *) {
		cursor: grabbing !important;
	}
	:global(body[data-launchpad-drag="refused"] *) {
		cursor: not-allowed !important;
	}
	/* A launchpad row taking a drop is tinted over its own background. */
	.lp-drop-row {
		background-color: rgb(var(--color-primary-500) / 0.25) !important;
	}
</style>

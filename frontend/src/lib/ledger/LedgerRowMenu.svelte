<script>
	// The Ledger's row menu: where it opens and what it acts on, its context (launchpads, findings, test cases, palette), and the shortcuts that run its items.
	import { get } from "svelte/store";
	import { getModalStore, getToastStore } from "@skeletonlabs/skeleton";
	import RowMenu from "./RowMenu.svelte";
	import { menuAction, menuFor, pairURL } from "./rowMenu.js";
	import { select } from "../storeSelect.js";
	import { launchpadStore } from "../../stores/launchpadStore";
	import { highlightPalette } from "../../stores/highlightsStore";
	import { testCaseStore } from "../../stores/testCaseStore";
	import { findingStore } from "../../stores/findingStore";
	import { extensionActions } from "../../stores/extensionActionsStore.js";
	import {
		focusedPair,
		ledgerStore,
		selectionSize,
		selectionTarget as storeSelectionTarget,
	} from "../../stores/ledgerStore";
	import { drawings, recipes } from "../tools/documents.js";
	import { projectData } from "../../stores/projectData.js";
	import { chefShown } from "../platform.js";

	import { toastDone } from "../toasts.js";
	// The table (LedgerTable) and the area that holds it, to place the menu.
	export let table;
	export let tableArea;
	// The page's drawer state and focused pair.
	export let drawerOpen = false;
	export let focusID = null;
	// Runs a chosen item's action on its target (ledgerActions.js).
	export let runMenuAction;

	const modalStore = getModalStore();
	const toastStore = getToastStore();
	// How many pairs are selected; a ⌘A selection's count arrives after.
	const liveSize = select(ledgerStore, selectionSize);

	// What an action runs on (selectionTarget in the store).
	const selectionTarget = () => storeSelectionTarget(get(ledgerStore));

	// The row menu: whether it shows, where, and the pairs it acts on, taken
	// from the selection when it opens.
	// `target` is what the menu's actions run on (see selectionTarget).
	// `column` is the right-clicked column (null from the keyboard), and
	// `clicked` the right-clicked or focused pair.
	let rowMenu = { open: false, x: 0, y: 0, pairs: [], target: null, column: null, clicked: null };

	function ensureMenuStores() {
		projectData.ensureLoaded("launchpad").catch(() => {});
		projectData.ensureLoaded("tool-documents").catch(() => {});
		projectData.ensureLoaded("logbook").catch(() => {});
	}

	// Opens the row menu at a point, on the selection or `target`, from a
	// right-click on `column` of `clicked`, or from the keyboard.
	export function openRowMenu(x, y, target = selectionTarget(), { column = null, clicked = null } = {}) {
		if (target.pairs.length === 0) return;
		ensureMenuStores();
		rowMenu = { open: true, x, y, pairs: target.pairs, target, column, clicked };
	}

	// Opens the row menu under the focused row, as ⌘⇧. and the menu key do.
	export function openRowMenuAtFocus() {
		if (!drawerOpen || $modalStore[0]) return;
		if (rowMenu.open) {
			rowMenu = { ...rowMenu, open: false };
			return;
		}
		table?.reveal(focusID);
		const rect = table?.rowRect(focusID) ?? tableArea?.getBoundingClientRect();
		if (!rect) return;
		openRowMenu(rect.left + 200, rect.bottom, selectionTarget(), { clicked: focusedPair(get(ledgerStore)) });
	}

	$: rowMenuContext = {
		numberOf: (pair) => ledgerStore.pairNumber(pair.ID),
		launchpads: $launchpadStore.launchpads,
		findings: $findingStore,
		testCases: $testCaseStore,
		drawings: $drawings,
		recipes: $recipes,
		chef: $chefShown,
		palette: $highlightPalette,
		extensions: $extensionActions,
		pendingLaunches: Object.values($launchpadStore.launchesById ?? {}).filter((launch) => launch.Status === "pending"),
		all: Boolean(rowMenu.target?.all),
		count: rowMenu.target?.all ? $liveSize : null,
		// What Query leads with, what it leaves out, and whose values it
		// offers under ⌘A. Shortcuts pass no column.
		column: rowMenu.column,
		query: $ledgerStore.queryText,
		clicked: rowMenu.clicked,
	};

	// The row menu for the drawer's editors (pairEditorMenu.js): the focused
	// pair alone, the one they show, whatever else is selected.
	export function editorMenu() {
		const pair = focusedPair(get(ledgerStore));
		if (!drawerOpen || !pair) return null;
		ensureMenuStores();
		const target = { pairs: [pair], selection: { ids: [String(pair.ID)] }, all: false, count: 1 };
		const number = ledgerStore.pairNumber(pair.ID);
		return {
			items: menuFor(target.pairs, { ...rowMenuContext, all: false, count: null, column: null, clicked: pair }),
			run: (action) => runMenuAction(action, target),
			title: number ? `Request ${number}` : "Request",
			detail: `${pair.Method ?? ""} ${pairURL(pair)}`.trim(),
		};
	}

	// A shortcut runs its row menu item on the selection, exactly as choosing
	// it would; when the menu disables it (say, Copy under ⌘A over pairs the
	// table hasn't loaded), it says why instead. The item must carry this
	// `actionId` (menuFor in rowMenu.js), or the shortcut does nothing.
	export function runShortcut(actionId) {
		if (!drawerOpen) return;
		rowMenu = { ...rowMenu, open: false };
		const target = selectionTarget();
		if (target.pairs.length === 0) return;
		const context = { ...rowMenuContext, all: target.all, count: target.all ? $liveSize : null, column: null, clicked: null };
		const item = menuAction(menuFor(target.pairs, context), actionId);
		if (!item) return;
		if (item.disabled) {
			toastDone(toastStore, item.hint);
			return;
		}
		runMenuAction(item.action, target);
	}
</script>

<RowMenu
	bind:open={rowMenu.open}
	x={rowMenu.x}
	y={rowMenu.y}
	pairs={rowMenu.pairs}
	context={rowMenuContext}
	on:action={(e) => runMenuAction(e.detail, rowMenu.target)}
	on:close={(e) => e.detail.refocus && table?.focus()}
/>

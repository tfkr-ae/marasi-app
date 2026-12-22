<script context="module">
	let nextTableId = 0;
</script>

<script>
	// The Ledger table: one windowed list with fixed-height rows, so only the
	// rows in view render however many the table holds. A highlighted row
	// has a 3px stripe in its colour and a light tint; the stripe stays when
	// the row is selected. Selected rows are tinted; the focused one, which
	// the drawer shows, is also outlined.
	//
	// `rows` is the store's window of loaded pages. The table reports the
	// rows in view (`viewport`) so pages load and drop around them, and when
	// rows are added or dropped above, it keeps the top row in view where it
	// was, so nothing moves under the researcher.
	//
	// The columns come from the column layout (GLOSSARY; columnLayout.js),
	// the desktop's or, on a phone, the phone's own, and the table never
	// scrolls sideways: one `--cols` template that the header, rows and
	// ghost rows read. Drag a border to
	// resize (it follows the pointer once a frame and commits on release,
	// with an Undo toast for columns it hid), double-click one to fit the
	// column on its left, and drag a header sideways to move its column (a
	// click still sorts). A right-click on the header asks for the Columns
	// menu at the pointer (`columns`, with its { x, y }). On a phone the borders are finger-wide (24px), the
	// header at least 34px tall, and a double tap fits.
	import { afterUpdate, createEventDispatcher, onDestroy, onMount } from "svelte";
	import { getToastStore } from "@skeletonlabs/skeleton";
	import RowBadges from "./RowBadges.svelte";
	import MatchedLanes from "./MatchedLanes.svelte";
	import { LANES, hasMatches, pickedLane } from "./matchedIn.js";
	import ColumnBorder from "./ColumnBorder.svelte";
	import { systemTextScale, textScale, textSize } from "../../stores/textSizeStore.js";
	import { columnLayoutFor } from "../../stores/columnLayoutStore.js";
	import { mobile } from "../platform.js";
	import { toastUndo } from "../toasts.js";
	import { DEFAULT_ORDER, capsFor, fit, fitNumber, fitTo, move, settle, withCaps, withLanes } from "./columnLayout.js";
	import { canResize, dragView, dropSpot, hidMessage, highestNumber, isDoublePress } from "./columnTable.js";
	import { ledgerRowHeight } from "../textSize.js";
	import {
		formatSize,
		protocolText,
		protocolTitle,
		headerHeight,
		keepRowInPlace,
		pageDistance,
		rowsPerView,
		topRow,
		rowHighlight,
		scrollToReveal,
		shortType,
		meetsFooter,
		meetsHeader,
		scrollToCenter,
		sortAria,
		sortMark,
		sortTitle,
		statusText,
		visibleRange,
	} from "./table.js";
	import { sameID } from "./pairs.js";
	import { oneLine } from "../oneLine.js";
	import { METHOD_CLASS, shortTime, statusClass } from "../launchpad/format.js";
	import { searchesBodyText } from "../ledgerQueryFields.js";
	import { mountDragShield } from "../resizeDrag.js";

	/** The rows, top to bottom. */
	/** True when the drawer's border runs right under the table. */
	export let drawerBelow = false;
	/** True while the drawer above/below is actively being drag-resized. */
	export let resizing = false;
	export let rows = [];
	/** Optional O(1) Map<string, number> of row ID -> index (from tableRowIndexMap). */
	export let rowIndexMap = null;
	/** Optional cached `{ maxNumber, hasMatches }` over `rows` (from tableRowsMeta). */
	export let rowsMeta = null;
	/** The matched_in lanes picked above the table (MatchedFacets): their rows are marked, the rest dimmed. */
	export let pickedLanes = new Set();
	/** The focused pair's ID, or null. */
	export let focusId = null;
	/** The selected pairs' IDs, as strings. */
	export let selectedIds = new Set();
	/** The highlight palette (stores/highlightsStore.js). */
	export let palette = [];
	/** The query the results ran ("" for the live view): # sizes to the highest pair number seen in them. */
	export let resultsKey = "";
	/** The sort: { field, desc }. */
	export let sort = null;
	/**
	 * True when rows added at the top should show while the table is
	 * scrolled to the top (the newest-first live view).
	 */
	export let pinTop = false;
	/** Changes when fresh results load from the top; the table scrolls there. */
	export let resetKey = 0;
	/**
	 * True while Marasi reads fresh results: ghost rows fill the view in
	 * place of the rows, which are about to be replaced.
	 */
	export let ghost = false;
	/** Out: the columns hidden for room, for the Columns button's +N. */
	export let squeezed = [];

	const dispatch = createEventDispatcher();
	const toastStore = getToastStore();
	const OVERSCAN = 15;
	// The phone keeps a column layout, and columns, of its own
	// (stores/columnLayoutStore.js).
	$: columnLayout = columnLayoutFor($mobile);
	// While the results carry matched_in, the badges column also holds the lanes.
	$: lanes = rowsMeta ? rowsMeta.hasMatches : rows.some(hasMatches);
	$: baseColumns = withLanes(columnLayout.columns, lanes, remPx);

	let header;
	let tableWidth = 0;
	$: remPx = 16 * $textScale;
	// # fits the highest pair number in the results, in full: the highest
	// seen, as the window drops pages while it scrolls. Only its digits matter.
	let numbers = null;
	$: numbers = rowsMeta
		? { key: resultsKey, largest: numbers?.key === resultsKey ? Math.max(numbers.largest, rowsMeta.maxNumber) : rowsMeta.maxNumber }
		: highestNumber(numbers, resultsKey, rows);
	// A body text search can miss text past a cut body's first 256 KB, so
	// the badges then mark such pairs.
	$: bodySearch = searchesBodyText(resultsKey);
	$: digits = String(Math.max(1, numbers.largest)).length;
	$: largest = 10 ** digits - 1;
	// Each capped column's widest value, measured in the page's fonts. Reuse one
	// canvas context and cache the computed font families so we don't trigger a
	// synchronous style recalc whenever `largest` or `lanes` updates.
	let caps = {};
	let measureCtx = null;
	let cachedFontKey = null;
	let cachedFonts = null;
	function measureCaps(columns, remPx, largest, lanes) {
		if (!measureCtx) measureCtx = document.createElement("canvas").getContext("2d");
		const size = 0.6875 * remPx;
		if (cachedFontKey !== remPx || !cachedFonts) {
			cachedFontKey = remPx;
			cachedFonts = {
				cell: `400 ${size}px ${getComputedStyle(viewport).fontFamily}`,
				header: `600 ${size}px ${getComputedStyle(header).fontFamily}`,
			};
		}
		caps = capsFor(columns, {
			largest,
			lanes,
			remPx,
			textWidth: (text, kind) => ((measureCtx.font = cachedFonts[kind]), measureCtx.measureText(text).width),
		});
	}
	$: if (header && viewport) measureCaps(baseColumns, remPx, largest, lanes);
	$: cols = withCaps(fitNumber(baseColumns, largest), caps);
	$: fitted = fit($columnLayout, (tableWidth || 1280) / remPx, cols);
	$: squeezed = fitted.squeezed;
	// A border being dragged draws the drag's own widths (`live`); the
	// layout changes once, when it ends.
	let live = null;
	$: view = live ?? fitted;
	// The columns whose right border no drag can move (two capped columns at
	// their widest): their border shows no resize cursor.
	$: fixedBorders = new Set(fitted.shown.filter((_, i) => !canResize(fitted.widths, fitted.shown, i, cols)));

	// Width changes from the layout (Undo, a column shown or hidden, a
	// reset) ease; a drag and a window resize follow at once.
	// The first layout is the one the table opens with: it doesn't ease,
	// or every visit to the page would slide the columns into place.
	let easing = false;
	let easeTimer;
	let layoutSeen = false;
	$: noteLayout($columnLayout);
	function noteLayout() {
		if (!layoutSeen) return void (layoutSeen = true);
		easing = true;
		clearTimeout(easeTimer);
		easeTimer = setTimeout(() => (easing = false), 200);
	}

	function commit({ layout, hid }, before) {
		columnLayout.set(layout);
		if (!hid.length) return;
		toastUndo(toastStore, hidMessage(hid, cols), () => columnLayout.set(before));
	}

	// ---- Resize: drag the border after shown column `i`. Move and release
	// are followed on the window: the border can vanish mid-drag when its
	// column collapses. ----
	let colResizing = null;
	let removeColShield = null;
	let frame = 0;
	let lastX = 0;
	let lastPress = null;
	function startResize(event, i) {
		if (event.button !== 0) return;
		event.stopPropagation();
		event.preventDefault();
		// The click that follows can land on a header once the border moves
		// (a double tap's fit), and must not sort.
		dragged = true;
		const now = performance.now();
		if (isDoublePress(lastPress, i, now)) {
			lastPress = null;
			fitToContent(i);
			return;
		}
		lastPress = { border: i, at: now };
		lastX = event.clientX;
		colResizing = { i, x: event.clientX, start: { ...fitted.widths }, shown: fitted.shown, before: $columnLayout };
		removeColShield?.();
		removeColShield = mountDragShield("col");
	}
	const dragAt = (x) => dragView(colResizing.start, colResizing.shown, colResizing.i, (x - colResizing.x) / remPx, cols);
	function moveResize(event) {
		lastX = event.clientX;
		if (frame) return;
		frame = requestAnimationFrame(() => {
			frame = 0;
			if (colResizing) live = dragAt(lastX);
		});
	}
	function endResize() {
		cancelAnimationFrame(frame);
		frame = 0;
		removeColShield?.();
		removeColShield = null;
		const { x, shown, before } = colResizing;
		if (lastX !== x) {
			const done = dragAt(lastX);
			commit(settle(before, done.widths, shown, done.taker, cols), before);
		}
		colResizing = null;
		live = null;
	}
	// Fits shown column `i` to its content: a capped column to its cap, Host,
	// Path or Type to its longest value on screen or its label.
	function fitToContent(i) {
		const key = fitted.shown[i];
		let target = cols[key].max;
		if (target == null) {
			// The text's own width: a cell clips sideways, so its scrollWidth
			// is only its box. 12px is the cell's padding.
			const range = document.createRange();
			const textWidth = (el) => (range.selectNodeContents(el), range.getBoundingClientRect().width);
			const label = header.querySelector(`[data-col="${key}"] .ledger-label`);
			let px = label ? textWidth(label) + 14 : 0;
			for (const cell of viewport.querySelectorAll(`.ledger-row > [data-col="${key}"]`)) px = Math.max(px, textWidth(cell) + 12);
			target = (px + 2) / remPx;
		}
		const before = $columnLayout;
		commit(fitTo(before, fitted, i, target, cols), before);
	}

	// ---- Reorder: drag a header sideways; a click without one sorts. ----
	let press = null;
	let dragGeom = null;
	let dragging = null;
	let dragged = false;
	function onHeaderDown(event, key) {
		dragged = false;
		if (event.button !== 0) return;
		press = { key, x: event.clientX, slack: event.pointerType === "touch" ? 10 : 5 };
		dragGeom = null;
	}
	function moveHeader(event) {
		if (!dragging && Math.abs(event.clientX - press.x) < press.slack) return;
		if (!dragGeom) {
			const box = header.getBoundingClientRect();
			const cells = [...header.querySelectorAll(":scope > [data-col]")]
				.filter((el) => el.dataset.col !== press.key)
				.map((el) => {
					const r = el.getBoundingClientRect();
					return { key: el.dataset.col, left: r.left - box.left, right: r.right - box.left };
				});
			dragGeom = { left: box.left, cells };
		}
		const x = event.clientX - dragGeom.left;
		dragging = { key: press.key, x, ...dropSpot(dragGeom.cells, x) };
	}
	function endHeader() {
		if (dragging) {
			dragged = true;
			const order = move($columnLayout.order, dragging.key, dragging.before);
			if (order.join() !== $columnLayout.order.join()) columnLayout.set({ ...$columnLayout, order });
		}
		press = null;
		dragGeom = null;
		dragging = null;
	}
	function onHeaderClick(column) {
		// A drag that ends over its own header still sends a click, and so
		// can a border press (startResize).
		if (dragged) dragged = false;
		else dispatch("sort", column.sort);
	}

	function onWindowPointerMove(event) {
		if (colResizing) moveResize(event);
		else if (press) moveHeader(event);
	}
	function onWindowPointerUp(event) {
		// The drag ends where the pointer lifts, not at its last move.
		if (colResizing && event?.type === "pointerup") lastX = event.clientX;
		if (colResizing) endResize();
		if (press) endHeader();
	}

	// Two-phase overscan: paint all visible rows + a 2-row buffer on the opening
	// frame to cut initial DOM creation roughly in half, then expand to full
	// OVERSCAN on the next animation frame for smooth scrolling.
	const tableClass = `lg-table-${++nextTableId}`;
	let gridStyleEl = null;
	let gridRule = null;
	let appliedTemplate = "";
	$: if (gridRule && view.template !== appliedTemplate) {
		appliedTemplate = view.template;
		gridRule.style.gridTemplateColumns = appliedTemplate;
	}

	const INITIAL_OVERSCAN = 2;
	let viewport;
	let scrollTop = 0;
	let height = 600;
	let overscan = INITIAL_OVERSCAN;
	let overscanFrame = 0;
	// The table's size, read on mount so the opening frame fits the real width
	// and rows, then followed from ResizeObserver entries (no forced layout
	// reads and no Svelte 4 dimension-binding iframes). Applying `grid-template-columns`
	// through a direct CSS rule on `.lg-row` avoids mutating an inherited CSS
	// custom property on `.ledger-table` (which otherwise invalidates styles on
	// all ~560 descendant cell elements on every dock/column resize frame).
	onMount(() => {
		gridStyleEl = document.createElement("style");
		gridStyleEl.textContent = `.${tableClass} .lg-row { grid-template-columns: ${view.template}; }`;
		document.head.appendChild(gridStyleEl);
		gridRule = gridStyleEl.sheet?.cssRules?.[0] ?? null;
		appliedTemplate = view.template;

		tableWidth = viewport.clientWidth;
		height = viewport.clientHeight;
		let pendingSize = null;
		let resizeFrame = 0;
		const applySize = () => {
			resizeFrame = 0;
			if (!pendingSize) return;
			const { w, h } = pendingSize;
			pendingSize = null;
			if (w !== tableWidth) tableWidth = w;
			// During vertical drawer drag, avoid shrinking-only DOM row unmounts
			// on every pixel; grow immediately if needed and settle on drag end.
			if (resizing) {
				if (h > height) height = h;
			} else if (h !== height) {
				height = h;
			}
		};
		const observer = new ResizeObserver((entries) => {
			const entry = entries[entries.length - 1];
			if (!entry) return;
			const w = Math.round(entry.contentRect.width);
			const h = Math.round(entry.contentRect.height);
			if (w === tableWidth && h === height && !pendingSize) return;
			pendingSize = { w, h };
			if (!resizeFrame) resizeFrame = requestAnimationFrame(applySize);
		});
		observer.observe(viewport);
		overscanFrame = requestAnimationFrame(() => {
			overscanFrame = 0;
			overscan = OVERSCAN;
		});
		return () => {
			if (overscanFrame) cancelAnimationFrame(overscanFrame);
			if (resizeFrame) cancelAnimationFrame(resizeFrame);
			removeColShield?.();
			removeColShield = null;
			observer.disconnect();
			gridStyleEl?.remove();
			gridStyleEl = null;
			gridRule = null;
		};
	});

	// Once a vertical drawer resize settles, sync the exact viewport height and
	// report the settled viewport range once.
	let wasResizing = false;
	$: if (resizing !== wasResizing) {
		wasResizing = resizing;
		if (!resizing && viewport) {
			const h = viewport.clientHeight;
			const w = viewport.clientWidth;
			if (w !== tableWidth) tableWidth = w;
			if (h !== height) height = h;
			noteScroll();
		}
	}

	// Rows grow with the Text size; every scroll and row-position helper takes this height.
	$: rowHeight = ledgerRowHeight($textSize, $systemTextScale);
	$: headerPx = headerHeight(rowHeight, { touch: $mobile });
	$: rowsHeight = Math.max(0, height - headerPx);
	$: range = visibleRange({
		scrollTop,
		height: rowsHeight,
		count: rows.length,
		rowHeight,
		overscan,
	});
	$: shown = rows.slice(range.start, range.end);
	$: ghostRows = ghost ? rowsPerView(rowsHeight, rowHeight) : 0;
	// Each ghost cell's bar width, as a share of its cell, by column in
	// DEFAULT_ORDER, varied by row so the ghost reads as rows rather than
	// stripes.
	const GHOST_WIDTHS = [
		[0.5, 0, 0.7, 0.5, 0.8, 0.9, 0.5, 0.6, 0.5, 0.5],
		[0.4, 0, 0.7, 0.6, 0.6, 0.6, 0.5, 0.5, 0.4, 0.5],
		[0.5, 0, 0.7, 0.4, 0.8, 0.75, 0.5, 0.7, 0.6, 0.4],
	];

	// The top row in view and how far it is scrolled into, so it can keep
	// its place when the rows change.
	let anchor = { id: null, offset: 0 };
	let laidOut = rows;
	let laidOutReset = resetKey;
	let laidOutRowHeight = ledgerRowHeight($textSize, $systemTextScale);
	let laidOutHeight = height;
	let reported = "";
	let scrollFrame = 0;
	onDestroy(() => {
		if (scrollFrame) cancelAnimationFrame(scrollFrame);
	});

	// Records the top row in view and reports the rows in view when they
	// changed.
	function noteScroll() {
		if (resizing) return;
		const { index: top, offset } = topRow(scrollTop, rowHeight);
		anchor = { id: rows[top]?.ID ?? null, offset };
		// From `height`, not `rowsHeight`: on mount this runs in the same flush
		// as the measurement in `onMount`, before `rowsHeight` follows it, and
		// Svelte runs `afterUpdate` once a flush, so it would report too few.
		const visible = rowsPerView(Math.max(0, height - headerPx), rowHeight);
		const lastRow = Math.max(rows.length - 1, 0);
		const view = {
			first: Math.min(top, lastRow),
			last: Math.min(top + visible, lastRow),
			atTop: scrollTop <= 0,
		};
		const key = `${view.first}:${view.last}:${view.atTop}:${rows.length}`;
		if (key === reported) return;
		reported = key;
		dispatch("viewport", view);
	}

	afterUpdate(() => {
		if (!viewport) return;
		const resetChanged = resetKey !== laidOutReset;
		const rowsChanged = rows !== laidOut;
		const rowHeightChanged = rowHeight !== laidOutRowHeight;
		const heightChanged = height !== laidOutHeight;
		// Skip layout reads when only selection, focus, sort indicator or palette changed.
		if (!resetChanged && !rowsChanged && !rowHeightChanged && !heightChanged) return;
		if (resetChanged) {
			// Fresh results: back to the top.
			laidOutReset = resetKey;
			laidOut = rows;
			viewport.scrollTop = 0;
		} else if (rowsChanged) {
			// The same results with rows added or dropped around the view.
			laidOut = rows;
			if (!(pinTop && viewport.scrollTop <= 0)) {
				const next = keepRowInPlace({ anchorID: anchor.id, offset: anchor.offset, rows, rowHeight, indexMap: rowIndexMap });
				if (next != null && next !== viewport.scrollTop) viewport.scrollTop = next;
			}
		} else if (rowHeightChanged) {
			// The Text size changed: the top row in view stays on top.
			const next = keepRowInPlace({ anchorID: anchor.id, offset: 0, rows, rowHeight, indexMap: rowIndexMap });
			if (next != null && viewport.scrollTop > 0) viewport.scrollTop = next;
		}
		laidOutRowHeight = rowHeight;
		laidOutHeight = height;
		scrollTop = viewport.scrollTop;
		noteScroll();
	});

	function flushScroll() {
		scrollFrame = 0;
		if (!viewport) return;
		if (overscan !== OVERSCAN) overscan = OVERSCAN;
		scrollTop = viewport.scrollTop;
		noteScroll();
	}

	function onScroll() {
		if (scrollFrame) return;
		scrollFrame = requestAnimationFrame(flushScroll);
	}

	/** Scrolls just enough to show the row with this ID. */
	/**
	 * Scrolls row `id` into view: as little as possible, or with `center`
	 * (a jump) into the middle when it is out of view.
	 */
	export function reveal(id, { center = false } = {}) {
		const index = rowIndexMap ? (rowIndexMap.get(String(id)) ?? -1) : rows.findIndex((row) => sameID(row.ID, id));
		if (!viewport || index < 0) return;
		// Measure now: `height` follows a resize only once the observer reports.
		const visible = Math.max(0, viewport.clientHeight - headerPx);
		const view = { scrollTop: viewport.scrollTop, height: visible, rowHeight };
		viewport.scrollTop = center ? scrollToCenter(view, index) : scrollToReveal(view, index);
	}
	/** Scrolls a viewport's height down (1) or up (-1). */
	export function page(direction) {
		if (viewport) viewport.scrollTop += direction * pageDistance(rowsHeight, rowHeight);
	}
	export function focus() {
		viewport?.focus();
	}
	/** Scrolls to the first row. */
	export function scrollToTop() {
		if (!viewport) return;
		if (scrollFrame) {
			cancelAnimationFrame(scrollFrame);
			scrollFrame = 0;
		}
		viewport.scrollTop = 0;
		flushScroll();
	}

	// ↑/↓ move the selection (⇧ extends it), ⌘A selects every row, and the
	// menu key or ⇧F10 opens the row menu. Esc belongs to the page.
	function onKeydown(event) {
		const primary = event.metaKey || event.ctrlKey;
		if (primary && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "a") {
			event.preventDefault();
			dispatch("selectall");
			return;
		}
		if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
			event.preventDefault();
			dispatch("menukey");
			return;
		}
		if (primary || event.altKey) return;
		if (event.key === "ArrowDown" || event.key === "ArrowUp") {
			event.preventDefault();
			dispatch("step", { step: event.key === "ArrowDown" ? 1 : -1, extend: event.shiftKey });
		}
	}

	// Pressing a row selects it: plain starts a drag sweep, ⌘/Ctrl toggles
	// and ⇧ selects a range. Right-clicks belong to the menu. A touch selects
	// on its tap instead (onRowClick): pressing would select whatever row a
	// scroll starts on and open the drawer, and the browser sends no click for
	// a touch that scrolled.
	let sweeping = false;
	let touched = false;
	function onRowPointerDown(event, id) {
		touched = event.pointerType === "touch";
		if (touched || event.button !== 0) return;
		const toggle = event.metaKey || event.ctrlKey;
		if (toggle || event.shiftKey) {
			dispatch("click", { id, toggle, range: event.shiftKey });
			return;
		}
		sweeping = true;
		dispatch("sweepstart", id);
	}
	// The column (columnLayout.js COLUMNS key) a right-click or a long press
	// (touch.js sends its contextmenu at the finger) landed on, which the row
	// menu's Query leads with.
	// Cells are trimmed to their text's height (text-box) and an empty cell
	// has none, so a click on the row's blank space falls back to the cell
	// spanning the click's x.
	function menuColumn(event) {
		const hit = event.target?.closest?.("[data-col]")?.dataset.col;
		if (hit) return hit;
		for (const cell of event.currentTarget?.querySelectorAll?.(":scope > [data-col]") ?? []) {
			const box = cell.getBoundingClientRect();
			if (box.width > 0 && event.clientX >= box.left && event.clientX < box.right) return cell.dataset.col;
		}
		return null;
	}
	function onRowClick(id) {
		if (touched) dispatch("click", { id, toggle: false, range: false });
	}
	function onRowPointerEnter(id) {
		if (sweeping) dispatch("sweep", id);
	}
	function endSweep() {
		if (!sweeping) return;
		sweeping = false;
		dispatch("sweepend");
	}

	/** The on-screen box of the row with this ID, or null when it isn't rendered. */
	export function rowRect(id) {
		const selector = `[data-row="${CSS.escape(String(id))}"]`;
		return viewport?.querySelector(selector)?.getBoundingClientRect() ?? null;
	}

	// Dimmed cells use a translucent text colour, not opacity: WebKit paints
	// an element with opacity as its own layer, sized to the cell's
	// cap-trimmed box, which cut off the tops of its glyphs.
	const dim = "text-black/60 dark:text-surface-50/60";

	// The full content type under the pointer, in one fixed-positioned
	// tooltip for the whole table so the cell doesn't clip it (as the
	// badges' "+N" list does). It hangs from the cell's right edge: Type
	// sits near the window's right side.
	let typeTip = null;
	function showTypeTip(event, contentType) {
		if (!contentType) return;
		const rect = event.currentTarget.getBoundingClientRect();
		typeTip = { text: contentType, right: window.innerWidth - rect.right, top: rect.bottom + 4 };
	}
</script>

<svelte:window
	on:pointerup={(event) => (endSweep(), onWindowPointerUp(event))}
	on:pointercancel={onWindowPointerUp}
	on:pointermove={onWindowPointerMove}
	on:blur={endSweep}
/>

<!-- svelte-ignore a11y-no-noninteractive-tabindex -->
<div
	bind:this={viewport}
	on:scroll={(event) => {
		typeTip = null;
		onScroll(event);
	}}
	on:keydown={onKeydown}
	tabindex="0"
	class="ledger-table {tableClass} no-select relative h-full overflow-y-auto overflow-x-hidden font-mono focus:outline-none"
	class:lg-settle={easing && !live}
	class:cursor-col-resize={colResizing}
	role="grid"
	aria-busy={ghost}
	aria-rowcount={rows.length}
	aria-multiselectable="true"
>
	<!-- svelte-ignore a11y-no-static-element-interactions -->
	<div
		bind:this={header}
		class="ledger-header lg-row sticky top-0 z-10 border-b border-primary-500 bg-surface-100 font-sans text-2xs font-semibold dark:bg-surface-800"
		style="height: {headerPx}px; touch-action: pan-y"
		role="row"
		on:contextmenu={(event) => {
			event.preventDefault();
			// A long press on a phone isn't a right-click.
			if (!$mobile) dispatch("columns", { x: event.clientX, y: event.clientY });
		}}
	>
		{#each view.shown as key, i (key)}
			{@const column = cols[key]}
			{@const mark = sortMark(sort, column)}
			{@const edge = i < view.shown.length - 1}
			{#if column.sort}
				<button
					type="button"
					class="ledger-sort relative flex h-full items-center gap-0.5 {$mobile ? '' : 'hover:bg-surface-200-700-token'} {column.align === 'right'
						? 'justify-end'
						: 'justify-start'} {mark ? 'text-primary-500' : ''} !overflow-visible {dragging?.key === key ? 'opacity-30' : ''}"
					role="columnheader"
					data-col={key}
					aria-sort={sortAria(sort, column)}
					title={$mobile ? undefined : `${sortTitle(sort, column)} · drag to move`}
					data-sort={column.sort}
					on:pointerdown={(event) => onHeaderDown(event, key)}
					on:click={() => onHeaderClick(column)}
					><!-- The arrow never truncates, so the sort direction always shows. --><span class="ledger-label min-w-0 truncate"
						>{column.label}</span
					>{#if mark}<span class="shrink-0">{mark}</span>{/if}{#if edge}<ColumnBorder
							touch={$mobile}
							fixed={!colResizing && fixedBorders.has(key)}
							on:pointerdown={(event) => startResize(event, i)}
						/>{/if}</button
				>
			{:else}
				<span
					class="relative h-full !overflow-visible {dragging?.key === key ? 'opacity-30' : ''}"
					role="columnheader"
					data-col={key}
					title={$mobile ? undefined : "Drag to move"}
					on:pointerdown={(event) => onHeaderDown(event, key)}
					>{column.label}{#if edge}<ColumnBorder touch={$mobile} fixed={!colResizing && fixedBorders.has(key)} on:pointerdown={(event) => startResize(event, i)} />{/if}</span
				>
			{/if}
		{/each}
		{#if dragging}
			<!-- Where the dragged header drops, and its label under the pointer. -->
			<span
				class="pointer-events-none absolute top-0 z-30 h-full w-0.5 bg-primary-500 !p-0"
				style="left: {dragging.markX - 1}px"
			></span>
			<span
				class="ledger-header-drag pointer-events-none absolute top-0 z-30 flex h-full items-center border border-primary-500 bg-surface-50 px-2 shadow-lg dark:bg-surface-800"
				style="left: {Math.min(dragging.x + 8, tableWidth - 70)}px">{cols[dragging.key].label || cols[dragging.key].name}</span
			>
		{/if}
	</div>
	{#if live}
		<!-- The border being dragged, down the whole table. -->
		<span
			class="ledger-resize-guide pointer-events-none absolute z-20 w-[2px] bg-primary-500"
			style="top: {scrollTop}px; height: {height}px; left: {live.guide * remPx - 1}px"
		></span>
	{/if}
	{#if ghost}
		<div class="ledger-ghost" aria-hidden="true">
			{#each { length: ghostRows } as _, i}
				<div
					class="lg-row border-b border-surface-300/50 dark:border-surface-700/60"
					style="height: {rowHeight}px"
				>
					{#each view.shown as key (key)}
						{@const width = GHOST_WIDTHS[i % GHOST_WIDTHS.length][DEFAULT_ORDER.indexOf(key)]}
						<span class="flex items-center {cols[key].align === 'right' ? 'justify-end' : ''}" data-col={key}
							>{#if width}<span
									class="ledger-ghost-bar block h-2 animate-pulse bg-surface-300 dark:bg-surface-600"
									style="width: {width * 100}%; animation-delay: {(i % 6) * 120}ms"
								></span>{/if}</span
						>
					{/each}
				</div>
			{/each}
		</div>
	{:else}
		<div style="height: {rows.length * rowHeight}px; position: relative">
			<div style="position: absolute; left: 0; right: 0; top: {range.start * rowHeight}px">
				{#each shown as row, i (String(row.ID))}
					{@const selected = selectedIds.has(String(row.ID))}
					{@const focused = sameID(row.ID, focusId)}
					{@const onDrawer = focused && drawerBelow && meetsFooter(range.start + i, scrollTop, rowHeight, rowsHeight)}
					{@const pick = pickedLane(row, pickedLanes)}
					{@const color = pick != null && pick >= 0 ? LANES[pick].color : rowHighlight(row, palette)}
					<!-- svelte-ignore a11y-click-events-have-key-events a11y-interactive-supports-focus -->
					<div
						class="lg-row ledger-row relative border-b {pick === -1 ? 'opacity-30' : ''} {onDrawer
							? 'border-transparent'
							: 'border-surface-300/50 dark:border-surface-700/60'} {selected
							? 'bg-primary-500/25'
							: 'hover:bg-surface-200/70 dark:hover:bg-surface-700/60'}"
						style="height: {rowHeight}px;{color
							? ` box-shadow: inset 3px 0 0 ${color};`
							: ''}{color && !selected ? ` background-color: ${color}22;` : ''}"
						data-row={String(row.ID)}
						role="row"
						aria-selected={selected}
						on:pointerdown={(event) => onRowPointerDown(event, row.ID)}
						on:pointerenter={() => onRowPointerEnter(row.ID)}
						on:click={() => onRowClick(row.ID)}
						on:contextmenu|preventDefault={(event) => dispatch("menu", { row, event, column: menuColumn(event) })}
					>
						{#if focused}
							<!-- The focus frame: it covers the row's bottom border, and skips
							     its top edge right under the header, whose border is there. -->
							<span
								class="ledger-focus pointer-events-none absolute inset-x-0 -bottom-px top-0 border border-primary-500 !p-0 {meetsHeader(
									range.start + i,
									scrollTop,
									rowHeight,
								)
									? 'border-t-0'
									: ''} {onDrawer ? 'border-b-0' : ''}"
								aria-hidden="true"
							></span>
						{/if}
						{#each view.shown as key (key)}
							{#if key === "number"}<span class="text-right tabular-nums {dim}" data-col="number"
									>{row.Number || ""}</span
								>
							{:else if key === "badges"}<span class="flex items-center !overflow-visible !pl-1" data-col="badges"
									>{#if hasMatches(row)}<MatchedLanes {row} />{/if}<RowBadges {row} {bodySearch} /></span
								>
							{:else if key === "time"}<span class={dim} data-col="time">{shortTime(row.RequestedAt)}</span>
							{:else if key === "method"}<span class={METHOD_CLASS[row.Method] ?? ""} data-col="method"
									>{row.Method ?? ""}</span
								>
							{:else if key === "host"}<span title={row.Host} data-col="host">{oneLine(row.Host)}</span>
							{:else if key === "path"}<span title={row.Path} data-col="path">{oneLine(row.Path)}</span>
							{:else if key === "status"}<span class="text-right {statusClass(row.StatusCode)}" data-col="status"
									>{statusText(row.StatusCode)}</span
								>
							{:else if key === "type"}
								<!-- svelte-ignore a11y-no-static-element-interactions -->
								<span
									data-col="type"
									class="ledger-type {dim}"
									aria-label={row.ContentType || undefined}
									on:mouseenter={(event) => showTypeTip(event, row.ContentType)}
									on:mouseleave={() => (typeTip = null)}>{shortType(row.ContentType)}</span
								>
							{:else if key === "size"}<span class="text-right {dim}" data-col="size">{formatSize(row.Length)}</span>
							{:else if key === "protocol"}<span class={dim} data-col="protocol" title={protocolTitle(row) || undefined}
									>{protocolText(row)}</span
								>
							{/if}
						{/each}
					</div>
				{/each}
			</div>
		</div>
	{/if}
</div>

{#if typeTip}
	<div
		class="ledger-type-tip pointer-events-none fixed z-[80] max-w-[36rem] break-all border border-surface-300-600-token bg-surface-100-800-token px-2 py-1 font-mono text-2xs shadow-xl"
		style="right: {typeTip.right}px; top: {typeTip.top}px"
		role="tooltip"
	>
		{typeTip.text}
	</div>
{/if}

<style>
	.ledger-table {
		overflow-anchor: none;
		contain: strict;
	}
	.lg-row {
		display: grid;
		align-items: center;
		font-size: 0.6875rem;
		white-space: nowrap;
	}
	.ledger-row {
		contain: layout style;
	}
	/* Width changes from the layout ease rather than jump. */
	.lg-settle .lg-row {
		transition: grid-template-columns 140ms ease-out;
	}
	/* Each cell's box is trimmed to its capitals, so the row centres the
	   text itself rather than a line box whose glyph position depends on
	   the engine's font metrics (WebKit drew it ~2px low). Clipping only
	   sideways keeps the ellipsis and lets descenders show. */
	.lg-row > :global(*) {
		overflow-x: clip;
		overflow-y: visible;
		text-overflow: ellipsis;
		text-box: trim-both cap alphabetic;
		padding: 0 6px;
	}
	/* Captured text is clipped a little past its capitals too: room for
	   descenders, but stacked combining marks stay out of the rows around. */
	.ledger-row > [data-col="host"],
	.ledger-row > [data-col="path"] {
		overflow-y: clip;
		padding-block: 0.5em;
	}
	/* Skeleton's [data-sort]::after gives every sortable header a hidden
	   arrow and margin, which truncated the labels and our own arrow. */
	.ledger-sort::after {
		content: none !important;
		margin: 0 !important;
	}

</style>

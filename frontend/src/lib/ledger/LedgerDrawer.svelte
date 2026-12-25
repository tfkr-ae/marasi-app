<script>
	// The Ledger drawer: the focused pair, request and response side by side
	// in CodeMirror, with the top command strip, the left inspect/view rail
	// (or expanded details column), and the right workflow/actions rail (or
	// expanded actions column). On phone-width mobile ($phoneWidth: mobile &&
	// <= 40rem), the rails become mutually exclusive slide-over sidebars paired
	// with a unified 4-pane GPU swipe stage (DrawerMobileStage). Desktop never
	// enters the mobile stage. The pair is read in full through the Ledger
	// store; the page runs the actions the drawer dispatches.
	import { createEventDispatcher, onDestroy } from "svelte";
	import { getToastStore } from "@skeletonlabs/skeleton";
	import { Copy, PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, Search } from "lucide-svelte";
	import DrawerCommandStrip from "./DrawerCommandStrip.svelte";
	import DrawerEditorPane from "./DrawerEditorPane.svelte";
	import { LANES, laneTerms, matchedLane } from "./matchedIn.js";
	import DrawerLeftRail from "./DrawerLeftRail.svelte";
	import DrawerMobileStage from "./DrawerMobileStage.svelte";
	import DrawerPaneBar from "./DrawerPaneBar.svelte";
	import DrawerRightRail from "./DrawerRightRail.svelte";
	import { createDetailsCache } from "./detailsCache.js";
	import { drawerBodies, metadataText, pairTiming } from "./drawer.js";
	import { pairHasResponse, paneFindable, paneHeaderState, shortcutTooltip, PRETTIFY_HIDES } from "./drawerPresentation.js";
	import { SWIPE_PANES, setSidebars, toggleLeftSidebar, toggleRightSidebar } from "./drawerSwipe.js";
	import { findOpenIn, toggleFindIn } from "../editorFind.js";
	import { menuDispatcher } from "../keybindings/app.js";
	import { sameID } from "./pairs.js";
	import { browserViewRefusal } from "../browserView.js";
	import { mobile, phoneWidth } from "../platform.js";
	import { beginPager, movePager } from "../paneSwipe.js";
	import { overlayStyles, pullCommits, pullMode, pushReveal, pushStyles } from "../dock/dockSwipe.js";
	import { toastError, toastDone } from "../toasts.js";
	import { isAborted } from "../service/errors.js";
	import { createShownText } from "../prettify/shownText.js";
	import { marasiConfig, paneWrap, prettify } from "../../stores";
	import { joinedResponseStore } from "../../stores/joinedResponseStore.js";

	/** The Ledger store: getDetails, noteFullRead, getNote, getMetadata and saveNote. */
	export let store;
	/** The focused pair's table row. */
	export let pair;
	/** Its request number. */
	export let number;
	/** Its response, when it arrived after the pair was selected. */
	export let incomingResponse = null;
	export let maximised = false;
	/** Whether the left details column shows instead of the left rail. */
	export let leftExpanded = false;
	/** Whether the right actions column shows instead of the right rail. */
	export let rightExpanded = false;
	/** "note" or "metadata" while one shows in place of the response; null for the response. */
	export let pane = null;
	/** "raw" or "render" for the response pane; sticky while stepping pairs. */
	export let responseMode = "raw";
	/** The highlight colour, or null, and the palette. */
	export let highlight = null;
	export let palette = [];
	/** The findings and test cases that list the pair. */
	export let findings = [];
	export let testCases = [];
	/** Whether the pair is a WebSocket upgrade whose stream can open. */
	export let canOpenStream = false;
	/** The query the results came from: the drawer marks its terms where the pair matched. */
	export let query = "";

	const dispatch = createEventDispatcher();
	const toastStore = getToastStore();

	$: isNarrow = $phoneWidth;

	// Local mirrors for narrow mobile sidebars updated synchronously on gesture
	// end and corner toggle clicks so there is never a 1-frame snap-back waiting
	// for the store round-trip. Narrow mode enforces mutual exclusion via drawerSwipe.
	let uiLeft = leftExpanded;
	let uiRight = rightExpanded;
	$: {
		const normalized = isNarrow
			? setSidebars({ leftOpen: false, rightOpen: false }, { leftOpen: leftExpanded, rightOpen: rightExpanded })
			: { leftOpen: leftExpanded, rightOpen: rightExpanded };
		uiLeft = normalized.leftOpen;
		uiRight = normalized.rightOpen;
	}

	function commitNarrowSidebars(next) {
		const normalized = setSidebars({ leftOpen: uiLeft, rightOpen: uiRight }, next);
		uiLeft = normalized.leftOpen;
		uiRight = normalized.rightOpen;
		if (uiLeft !== leftExpanded) dispatch("expandLeft", uiLeft);
		if (uiRight !== rightExpanded) dispatch("expandRight", uiRight);
	}

	function toggleLeftCorner() {
		if (isNarrow) commitNarrowSidebars(toggleLeftSidebar({ leftOpen: uiLeft, rightOpen: uiRight }));
		else dispatch("expandLeft", !leftExpanded);
	}

	function toggleRightCorner() {
		if (isNarrow) commitNarrowSidebars(toggleRightSidebar({ leftOpen: uiLeft, rightOpen: uiRight }));
		else dispatch("expandRight", !rightExpanded);
	}

	// The pair (GetRawDetails): undefined while it loads, null when the read
	// failed. A newer pair's read wins, aborting the previous fetch so fast
	// arrow-key stepping never piles up body reads on Marasi's reader pool.
	// detailsCache.js makes stepping back and forth between recent pairs instant.
	const detailsCache = createDetailsCache();
	let details;
	let detailsFor = null;
	let detailsAbort = null;
	onDestroy(() => detailsAbort?.abort());
	$: loadDetails(pair);
	async function loadDetails(pairRow) {
		const id = pairRow.ID;
		if (sameID(detailsFor, id)) return;
		detailsFor = id;
		detailsAbort?.abort();
		detailsAbort = null;
		const hit = detailsCache.get(id, pairRow);
		if (hit) {
			store.noteFullRead?.(id, hit);
			details = hit;
			if (sameID(noteFor, id) && typeof note !== "string" && hit.Note !== undefined) note = hit.Note ?? "";
			return;
		}
		details = undefined;
		const controller = new AbortController();
		detailsAbort = controller;
		const row = await store.getDetails(id, { signal: controller.signal }).catch((error) => {
			if (isAborted(error)) return undefined;
			console.error("Reading the request failed:", error);
			return null;
		});
		if (row === undefined) return;
		if (row) {
			detailsCache.set(id, pairRow, row);
			store.noteFullRead?.(id, row);
		}
		if (sameID(detailsFor, id)) {
			details = row ?? null;
			// GET /traffic/{id} already includes the pair's note, so a pair
			// without has_note avoids a redundant GET /notes/{id} round trip.
			// Never substitute "" when the details read itself failed.
			if (sameID(noteFor, id) && typeof note !== "string") {
				if (row) note = row.Note ?? "";
				else if (pairRow.Metadata?.has_note != 1) note = null;
			}
		}
	}

	// The pair's note: undefined while it loads, null when reading failed,
	// or a string once loaded. It is read again whenever the row is (a bulk
	// note change or another client's note event makes a new row). While the
	// note is open here, the editor holds it: another client's text replaces
	// it only when nothing typed is waiting to save, and `noteVersion` then
	// starts the editor again from it.
	let note = undefined;
	let noteFor = null;
	let noteVersion = 0;
	// The open note's save state: "saved", "unsaved", "saving" or "failed".
	// The rail's note button and narrow Note tab show it.
	let noteStatus = "saved";
	$: reloadNote(pair);
	async function reloadNote(row) {
		const id = row.ID;
		const samePair = sameID(noteFor, id);
		const editing = () => (isNarrow || pane === "note") && sameID(noteFor, id) && typeof note === "string";
		if (editing() && noteStatus !== "saved") return;
		if (!samePair) {
			note = undefined;
			noteStatus = "saved";
		}
		noteFor = id;
		// On initial selection of a pair without a note, loadDetails already
		// fetches the note in the single GET /traffic/{id} call — skip the
		// extra GET /notes/{id} round trip.
		if (!samePair && row.Metadata?.has_note != 1) {
			if (sameID(details?.Request?.ID, id)) note = details.Note ?? "";
			else if (sameID(detailsFor, id) && details === null) note = null;
			return;
		}
		let text;
		try {
			text = (await store.getNote(id)) ?? "";
		} catch (error) {
			console.error("Reading the note failed:", error);
			if (sameID(noteFor, id) && typeof note !== "string") note = null;
			return;
		}
		if (!sameID(noteFor, id)) return;
		if (!editing()) note = text;
		else if (noteStatus === "saved" && text !== note) {
			note = text;
			noteVersion += 1;
		}
	}
	$: if (!isNarrow && pane !== "note") noteStatus = "saved";
	function onNoteEdit(event) {
		if (sameID(event.detail.id, noteFor)) note = event.detail.text;
	}

	// The metadata, read when its pane opens (or on narrow mobile where Meta
	// sits in the 4-pane swipe track) and again whenever the row changes.
	let metadata = null;
	let metadataFor = null;
	$: if (pane === "metadata" || isNarrow) loadMetadata(pair);
	else metadataFor = null;
	async function loadMetadata(row) {
		if (metadataFor === row) return;
		if (!sameID(metadataFor?.ID, row.ID)) metadata = null;
		metadataFor = row;
		const value = await store.getMetadata(row.ID).catch((error) => {
			console.error("Reading the metadata failed:", error);
			return {};
		});
		if (metadataFor === row) metadata = metadataText(value);
	}

	const joined = joinedResponseStore.createPreview();
	onDestroy(() => joined.destroy());

	$: pairDetails = sameID(details?.Request?.ID, pair?.ID) ? details : null;
	$: pairIncoming = sameID(incomingResponse?.ID, pair?.ID) ? incomingResponse : null;
	// Which bodies search reads only in part: the full read's, else the row's.
	$: indexCut = pairDetails?.IndexCut ?? pair?.IndexCut ?? null;
	$: joined.sync({
		id: pair?.ID,
		active: (isNarrow || pane === null) && pair?.ID != null,
		hasResponse: Boolean(pairIncoming?.Raw || pairDetails?.Response?.Raw || Number(pair?.StatusCode) > 0),
		sources: [pair?.Streamed, pairIncoming?.Streamed, pairDetails?.Streamed, pairDetails?.Metadata?.streamed],
	});

	// The query's terms by lane, read again only when the query changes, so a
	// pair switch hands the editors the same terms; and where this pair matched.
	$: terms = laneTerms(query);
	$: match = { terms, lanes: Object.fromEntries(LANES.map((lane) => [lane.key, matchedLane(pair, lane.key)])) };
	// Where Prettify reshaped a body Marasi matched, so its marks don't show:
	// the lane's colour by pane, which marks that pane's Prettify control.
	let prettifyHidesIn = {};
	const onPrettifyHides = (pane, color) => {
		if ((prettifyHidesIn[pane] ?? null) !== color) prettifyHidesIn = { ...prettifyHidesIn, [pane]: color };
	};
	// The raw text of each side, and what its pane shows of it.
	$: bodies = drawerBodies(pairDetails, { incomingResponse: pairIncoming, joinedResponse: $joined });
	const requestShown = createShownText();
	const responseShown = createShownText();
	onDestroy(() => {
		requestShown.destroy();
		responseShown.destroy();
	});
	$: requestShown.sync({ id: pair.ID, text: bodies.request, on: $prettify.request, kept: detailsCache.kept(pair.ID, "request") });
	$: responseShown.sync({ id: pair.ID, text: bodies.response, on: $prettify.response, kept: detailsCache.kept(pair.ID, "response") });
	/** The text a copy of pair `id`'s "request" or "response" takes from its pane; "" when the pane has none of it. */
	export function textFor(id, side) {
		return (side === "request" ? requestShown : responseShown).textFor(id);
	}
	$: syntaxMode = $marasiConfig.SyntaxMode;
	$: hasResponseBody = Boolean(bodies.response);
	$: hasResponse = pairHasResponse(pair, { incomingResponse: pairIncoming, responseBody: bodies.response });
	$: rawResponseBytes = $joined != null ? null : (pairIncoming?.RawBytes ?? pairDetails?.Response?.RawBytes ?? null);
	$: responseContentType = pairIncoming?.ContentType ?? pairDetails?.Response?.ContentType ?? pair?.ContentType ?? "";
	$: responseStatusCode =
		Number(pairIncoming?.StatusCode) || Number(pairDetails?.Response?.StatusCode) || Number(pair?.StatusCode) || 0;
	$: responseTruncated = Boolean(
		pairDetails?.Metadata?.body_cut_short ||
			pairDetails?.Metadata?.body_too_large ||
			pair?.Metadata?.body_cut_short ||
			pair?.Metadata?.body_too_large,
	);
	$: canBrowserView =
		hasResponse &&
		!browserViewRefusal(pairIncoming ? { ...pair, StatusCode: pairIncoming.StatusCode } : pair);
	$: hasNote = note != null ? note.length > 0 : pair.Metadata?.has_note == 1;
	$: timing = pairTiming(pairIncoming ? { ...pair, RespondedAt: pairIncoming.RespondedAt } : pair);
	// Wrapping is on but a shown long string stopped an editor wrapping;
	// that pane's Wrap lines button shows it as an amber dot.
	let requestPaused = false;
	let responsePaused = false;
	$: wrapPausedIn = {
		request: requestPaused,
		response: responseMode !== "render" && hasResponseBody && responsePaused,
	};

	// Find and Copy for each editor sit in its header: the pane bar's two
	// halves, or on a phone the command strip beside the arrows, for the open
	// slide. Find is off while a side shows no editor (loading, Render).
	let requestBox;
	let responseBox;
	let drawerEl;
	let slide = SWIPE_PANES[0];
	$: findable = paneFindable({
		details,
		note,
		metadata,
		responseMode,
		hasResponseBody,
		requestShows: $requestShown.doc !== null,
		responseShows: $responseShown.doc !== null,
	});
	$: requestFindable = findable.request;
	$: rightFindable = findable[pane ?? "response"];
	$: slideFindable = findable[slide];
	$: slideHeader = paneHeaderState({
		pane: slide === "note" || slide === "metadata" ? slide : null,
		metadataBody: metadata,
		hasResponse,
		hasNote,
		noteLoaded: typeof note === "string",
		noteStatus,
	});
	$: slideCopy = slide === "request" ? slideHeader.left.copy : slideHeader.right.copy;
	$: slideFindLabel = slide === "request" ? "request" : slideHeader.right.findLabel;
	$: keymap = $menuDispatcher;

	function findIn(side) {
		toggleFindIn(side === "request" ? requestBox : responseBox);
	}
	// On a phone the drawer sits under the keyboard, which would cover the
	// find field, so opening find maximises the drawer (the field then sits
	// near the top) and closing every find panel in it (the icon, its ×,
	// Escape) restores it. Restoring by hand first leaves it restored.
	let findMaximised = false;
	let findWatch = null;
	let findWatchFrame = 0;
	const trackSlides = () => [...(drawerEl?.querySelectorAll(".ledger-drawer-mobile-track > *") ?? [])];
	function stopFindWatch() {
		if (findWatchFrame) {
			cancelAnimationFrame(findWatchFrame);
			findWatchFrame = 0;
		}
		findWatch?.disconnect();
		findWatch = null;
		findMaximised = false;
	}
	function watchFindClose() {
		findWatch?.disconnect();
		findWatch = new MutationObserver(() => {
			if (findWatchFrame) return;
			findWatchFrame = requestAnimationFrame(() => {
				findWatchFrame = 0;
				if (!findWatch || trackSlides().some(findOpenIn)) return;
				const restore = findMaximised && maximised;
				stopFindWatch();
				if (restore) dispatch("maximise");
			});
		});
		findWatch.observe(drawerEl, { childList: true, subtree: true });
	}
	// Restored by hand (maximised went from true to false) while find is open.
	let wasMaximised = maximised;
	$: {
		if (findMaximised && wasMaximised && !maximised) stopFindWatch();
		wasMaximised = maximised;
	}
	$: if (!isNarrow && findWatch) stopFindWatch();
	onDestroy(() => findWatch?.disconnect());

	function findInSlide() {
		const index = SWIPE_PANES.indexOf(slide);
		const opened = toggleFindIn(trackSlides()[index]) === "opened";
		if (opened && !maximised) {
			findMaximised = true;
			dispatch("maximise");
			watchFindClose();
		}
	}
	function copySlide() {
		if (!slideCopy || slideCopy.disabled) return;
		if (slideCopy.kind === "metadata") copyMetadata();
		else if (slideCopy.kind === "note") copyNote();
		else dispatch("action", slideCopy.actionId);
	}

	// The note as the editor holds it, unsaved edits included.
	function copyNote() {
		if (!note) return;
		navigator.clipboard
			.writeText(note)
			.then(() => toastDone(toastStore, "Note copied to clipboard"))
			.catch(() => toastError(toastStore, "Failed to copy note"));
	}

	function copyMetadata() {
		if (metadata == null) return;
		navigator.clipboard
			.writeText(metadata)
			.then(() => toastDone(toastStore, "Metadata copied to clipboard"))
			.catch(() => toastError(toastStore, "Failed to copy metadata"));
	}

	// Wider than a phone on a touch screen (unfolded, or a tablet in
	// landscape), a right swipe on the left rail opens the details and a left
	// swipe on the right rail opens the actions; the opposite swipe on an open
	// column closes it. There the columns draw over the editors, which keep
	// their width: a column follows the finger as it slides in over its rail
	// (overlayStyles), and a tap on the dimmed editors closes it. On the
	// desktop an expanded column sits beside the editors instead.
	const RAIL = 36; // w-9
	const COLUMN = 224; // w-56
	const SETTLE_MS = 180;
	let railTouch = null; // { side, gesture }
	let railPull = null; // { side, mode, dx, settle }
	let railSettleTimer;
	let railBody;
	onDestroy(() => clearTimeout(railSettleTimer));
	$: railSwipes = $mobile && !isNarrow;
	$: if (!railSwipes && (railTouch || railPull)) resetRailPull();
	function resetRailPull() {
		clearTimeout(railSettleTimer);
		railTouch = null;
		railPull = null;
	}
	// The gesture as the left rail sees it: the right rail's mirrored, so
	// "open" is always a swipe away from the drawer's edge.
	const facing = (side, gesture) =>
		side === "left" ? gesture : { ...gesture, dx: -gesture.dx, velocityX: -gesture.velocityX };
	let railFrame = 0;
	let pendingRailPull = null;
	let railActiveListeners = false;
	const railPassive = { passive: true };
	const railActive = { passive: false };

	function attachRailActive() {
		if (railActiveListeners || typeof window === "undefined") return;
		railActiveListeners = true;
		window.addEventListener("touchmove", railMove, railActive);
		window.addEventListener("touchend", railEnd, railPassive);
		window.addEventListener("touchcancel", railCancel, railPassive);
	}
	function detachRailActive() {
		if (!railActiveListeners || typeof window === "undefined") return;
		railActiveListeners = false;
		window.removeEventListener("touchmove", railMove, railActive);
		window.removeEventListener("touchend", railEnd, railPassive);
		window.removeEventListener("touchcancel", railCancel, railPassive);
	}

	let railStartAttached = false;
	$: if (typeof window !== "undefined") {
		if (railSwipes && !railStartAttached) {
			railStartAttached = true;
			window.addEventListener("touchstart", railStart, railPassive);
		} else if (!railSwipes && railStartAttached) {
			railStartAttached = false;
			window.removeEventListener("touchstart", railStart, railPassive);
			detachRailActive();
		}
	}

	function flushRailPull() {
		railFrame = 0;
		if (!pendingRailPull || railPull?.settle) return;
		railPull = pendingRailPull;
		pendingRailPull = null;
	}

	onDestroy(() => {
		if (railFrame) cancelAnimationFrame(railFrame);
		detachRailActive();
		if (railStartAttached && typeof window !== "undefined") {
			railStartAttached = false;
			window.removeEventListener("touchstart", railStart, railPassive);
		}
	});

	function railStart(event) {
		railTouch = null;
		if (!railSwipes || !railBody || railPull || event.touches.length !== 1) {
			detachRailActive();
			return;
		}
		// Only touches on the drawer, or handed to the sitemap's edge beside it,
		// never a menu or modal drawn over it.
		const target = event.target;
		if (!railBody.contains(target) && !target.closest?.(".lp-resize")) return;
		// By where the finger is, not the touch's target: the browser can hand
		// a touch on the rail's edge to a neighbour (the sitemap's resize handle).
		const { clientX: x, clientY: y } = event.touches[0];
		// Every match: an overlaid column draws over its rail, which stays.
		const under = (selector) =>
			[...(railBody?.querySelectorAll(selector) ?? [])].some((el) => {
				const box = el.getBoundingClientRect();
				return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
			});
		const side = under(".ledger-drawer-left-rail, .ledger-drawer-left-column")
			? "left"
			: under(".ledger-drawer-right-rail, .ledger-drawer-right-column")
				? "right"
				: null;
		if (!side) return;
		railTouch = { side, gesture: beginPager({ x, y, time: performance.now() }) };
		attachRailActive();
	}
	function railMove(event) {
		if (!railTouch || event.touches.length !== 1) return;
		const { clientX: x, clientY: y } = event.touches[0];
		const step = movePager(railTouch.gesture, { x, y, time: performance.now() });
		const { side } = railTouch;
		railTouch = { side, gesture: step.gesture };
		if (step.gesture.axis === "y") {
			railTouch = null;
			detachRailActive();
			return;
		}
		if (!step.preventDefault) return;
		const gesture = facing(side, step.gesture);
		const open = side === "left" ? uiLeft : uiRight;
		const mode = railPull?.mode ?? pendingRailPull?.mode ?? pullMode(gesture, !open);
		if (!mode) {
			railTouch = null;
			detachRailActive();
			return;
		}
		if (event.cancelable) event.preventDefault();
		if (!railPull) {
			railPull = { side, mode, dx: gesture.dx, settle: null };
			return;
		}
		pendingRailPull = { side, mode, dx: gesture.dx, settle: null };
		if (!railFrame) railFrame = requestAnimationFrame(flushRailPull);
	}
	function railEnd() {
		detachRailActive();
		if (railFrame) {
			cancelAnimationFrame(railFrame);
			railFrame = 0;
		}
		if (pendingRailPull) {
			railPull = pendingRailPull;
			pendingRailPull = null;
		}
		const touch = railTouch;
		railTouch = null;
		if (!touch || !railPull || railPull.settle) return;
		const { side, mode } = railPull;
		const commits = pullCommits(mode, facing(side, touch.gesture));
		const settle = (mode === "open") === commits ? "open" : "closed";
		railPull = { ...railPull, settle };
		clearTimeout(railSettleTimer);
		railSettleTimer = setTimeout(() => {
			const opened = settle === "open";
			if (side === "left" && opened !== uiLeft) {
				uiLeft = opened;
				dispatch("expandLeft", opened);
			}
			if (side === "right" && opened !== uiRight) {
				uiRight = opened;
				dispatch("expandRight", opened);
			}
			railPull = null;
		}, SETTLE_MS);
	}
	function railCancel() {
		detachRailActive();
		if (railFrame) {
			cancelAnimationFrame(railFrame);
			railFrame = 0;
		}
		pendingRailPull = null;
		railTouch = null;
		if (railPull && !railPull.settle) railPull = null;
	}
	$: railReveal = railPull
		? pushReveal(railPull.mode, railPull.dx, { strip: RAIL, panel: COLUMN, settle: railPull.settle })
		: null;
	$: railStyles = railReveal
		? railSwipes
			? overlayStyles(railReveal, railPull.side, { strip: RAIL, panel: COLUMN }, railPull.settle ? SETTLE_MS : 0)
			: pushStyles(railReveal, railPull.side, RAIL, railPull.settle ? SETTLE_MS : 0)
		: null;
	// The editors' dimming under an open or moving column (overlay only).
	$: scrimProgress = !railSwipes
		? 0
		: railPull
			? Math.max(railStyles?.progress ?? 0, railPull.side === "left" ? (uiRight ? 1 : 0) : uiLeft ? 1 : 0)
			: uiLeft || uiRight
				? 1
				: 0;
	function closeOverlays() {
		if (railPull) return;
		if (uiLeft) {
			uiLeft = false;
			dispatch("expandLeft", false);
		}
		if (uiRight) {
			uiRight = false;
			dispatch("expandRight", false);
		}
	}
	$: leftPullStyles = railPull?.side === "left" ? railStyles : null;
	$: rightPullStyles = railPull?.side === "right" ? railStyles : null;

	$: leftCornerOpen = uiLeft;
	$: rightCornerOpen = uiRight;

	const paneBox = "relative min-h-0 min-w-0 flex-1 bg-white dark:bg-[#282c34]";
	const cornerBtn = "flex h-6 w-6 flex-none items-center justify-center hover:bg-surface-200-700-token";
	const toolDisabled = "disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent";
</script>

<div bind:this={drawerEl} class="ledger-drawer flex h-full min-h-0 flex-col bg-surface-50 text-2xs dark:bg-surface-900">
	{#if highlight}
		<div class="ledger-drawer-highlight h-[2px] w-full flex-none" style="background: {highlight}" title="Highlighted"></div>
	{/if}
	<DrawerCommandStrip
		{pair}
		{number}
		incomingResponse={pairIncoming}
		responseBody={bodies.response}
		{maximised}
		{highlight}
		{palette}
		{canOpenStream}
		compact={isNarrow}
		on:step
		on:maximise
		on:close
		on:action
		on:highlight
	>
		<button
			slot="left-corner"
			type="button"
			class="ledger-drawer-expand ledger-drawer-expand-left relative {cornerBtn} {leftCornerOpen
				? 'bg-surface-200-700-token text-primary-500'
				: ''}"
			title={leftCornerOpen ? "Collapse the details" : isNarrow && prettifyHidesIn[slide] ? `Show the details. ${PRETTIFY_HIDES}` : "Show the details"}
			aria-label={leftCornerOpen ? "Collapse the details" : "Show the details"}
			aria-expanded={leftCornerOpen}
			on:click={toggleLeftCorner}
		>
			{#if leftCornerOpen}<PanelLeftClose size={14} />{:else}<PanelLeftOpen size={14} />{/if}
			{#if isNarrow && prettifyHidesIn[slide] && !leftCornerOpen}
				<span class="ledger-drawer-prettify-hides absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full" style="background: {prettifyHidesIn[slide]}"></span>
			{/if}
		</button>
		<svelte:fragment slot="tools">
			<button
				type="button"
				class="{cornerBtn} {toolDisabled}"
				disabled={!slideFindable}
				title="Find in {slideFindLabel}"
				aria-label="Find in {slideFindLabel}"
				data-testid="drawer-find-slide"
				on:click={findInSlide}
			>
				<Search size={14} />
			</button>
			{#if slideCopy}
				<button
					type="button"
					class="{cornerBtn} {toolDisabled}"
					disabled={slideCopy.disabled}
					title={slideCopy.disabled && slideCopy.disabledHint
						? slideCopy.disabledHint
						: shortcutTooltip(slideCopy.label, slideCopy.actionId, keymap)}
					aria-label={slideCopy.label}
					data-testid="drawer-copy-slide"
					on:click={copySlide}
				>
					<Copy size={13} />
				</button>
			{/if}
		</svelte:fragment>
		<button
			slot="right-corner"
			type="button"
			class="ledger-drawer-expand-right {cornerBtn} {rightCornerOpen
				? 'bg-surface-200-700-token text-primary-500'
				: ''}"
			title={rightCornerOpen ? "Collapse the actions" : "Show the actions"}
			aria-label={rightCornerOpen ? "Collapse the actions" : "Show the actions"}
			aria-expanded={rightCornerOpen}
			on:click={toggleRightCorner}
		>
			{#if rightCornerOpen}<PanelRightClose size={14} />{:else}<PanelRightOpen size={14} />{/if}
		</button>
	</DrawerCommandStrip>
	{#if isNarrow}
		<DrawerMobileStage
			{store}
			{pair}
			{details}
			requestShown={$requestShown}
			responseShown={$responseShown}
			onRequestAnyway={requestShown.prettifyAnyway}
			onResponseAnyway={responseShown.prettifyAnyway}
			responseText={bodies.response}
			{note}
			{noteFor}
			{noteVersion}
			{noteStatus}
			{metadata}
			{syntaxMode}
			{palette}
			{findings}
			{testCases}
			{match}
			{prettifyHidesIn}
			{timing}
			{hasResponse}
			{hasResponseBody}
			{rawResponseBytes}
			{responseContentType}
			{responseStatusCode}
			{responseTruncated}
			{canBrowserView}
			onBrowserView={() => dispatch("action", "ledger.drawer-open.copy-browser-view-url")}
			bind:responseMode
			{hasNote}
			{canOpenStream}
			{indexCut}
			{wrapPausedIn}
			{pane}
			leftOpen={uiLeft}
			rightOpen={uiRight}
			bind:slide
			on:sidebars={(e) => commitNarrowSidebars(e.detail)}
			on:pane={(e) => (pane = e.detail)}
			on:action
			on:highlight
			on:noteedit={onNoteEdit}
			on:notestatus={(e) => (noteStatus = e.detail)}
			on:prettifyhides={(e) => onPrettifyHides(e.detail.pane, e.detail.color)}
			on:requestsuspend={(e) => (requestPaused = e.detail)}
			on:responsesuspend={(e) => (responsePaused = e.detail)}
		/>
	{:else}
		<div
			bind:this={railBody}
			class="relative flex min-h-0 flex-1"
			class:overflow-hidden={!!railPull || railSwipes}
		>
			<DrawerLeftRail
				{pair}
				expanded={uiLeft}
				pullStyles={leftPullStyles}
				overlay={railSwipes}
				{palette}
				{note}
				{noteStatus}
				{findings}
				{testCases}
				{match}
				{pane}
				{timing}
				on:highlight
				on:pane={(e) => (pane = e.detail)}
			/>
			<div class="flex min-h-0 min-w-0 flex-1 flex-col">
				<DrawerPaneBar
					{pane}
					bind:responseMode
					requestBody={bodies.request}
					responseBody={bodies.response}
					metadataBody={metadata}
					{hasResponse}
					{hasNote}
					noteLoaded={typeof note === "string"}
					{noteStatus}
					{indexCut}
					{prettifyHidesIn}
					chunkedIn={{ request: $requestShown.chunked, response: $responseShown.chunked }}
					{wrapPausedIn}
					{requestFindable}
					{rightFindable}
					on:find={(e) => findIn(e.detail)}
					on:pane={(e) => (pane = e.detail)}
					on:action
					on:copymetadata={copyMetadata}
					on:copynote={copyNote}
				/>
				<div class="flex min-h-0 flex-1">
					<div bind:this={requestBox} class="ledger-drawer-request {paneBox} flex flex-col" data-pane-side="request">
						<DrawerEditorPane
							kind="request"
							{details}
							shown={$requestShown}
							onAnyway={requestShown.prettifyAnyway}
							{syntaxMode}
							wrap={$paneWrap.request}
							{match}
							on:prettifyhides={(e) => onPrettifyHides("request", e.detail)}
							on:prettify={() => prettify.set("request", false)}
							on:suspend={(e) => (requestPaused = e.detail)}
						/>
					</div>
					<div
						bind:this={responseBox}
						class="ledger-drawer-response {paneBox} flex flex-col border-l border-surface-300-600-token"
						data-pane-side={pane === null ? "response" : null}
					>
						<DrawerEditorPane
							kind={pane ?? "response"}
							{details}
							shown={$responseShown}
							onAnyway={responseShown.prettifyAnyway}
							responseText={bodies.response}
							{syntaxMode}
							wrap={$paneWrap.response}
							{match}
							on:prettifyhides={(e) => onPrettifyHides("response", e.detail)}
							on:prettify={() => prettify.set("response", false)}
							{hasResponse}
							{hasResponseBody}
							{responseMode}
							{rawResponseBytes}
							{responseContentType}
							{responseStatusCode}
							{responseTruncated}
							{canBrowserView}
							onBrowserView={() => dispatch("action", "ledger.drawer-open.copy-browser-view-url")}
							onShowRaw={() => (responseMode = "raw")}
							{note}
							{noteFor}
							{noteVersion}
							saveNote={store.saveNote}
							{metadata}
							on:suspend={(e) => (responsePaused = e.detail)}
							on:noteedit={onNoteEdit}
							on:notestatus={(e) => (noteStatus = e.detail)}
						/>
					</div>
				</div>
			</div>
			{#if scrimProgress > 0}
				<button
					type="button"
					tabindex="-1"
					aria-label="Close the side columns"
					class="ledger-drawer-overlay-scrim absolute inset-0 z-20 cursor-default bg-black"
					style="opacity: {scrimProgress * 0.4}; transition: opacity {railPull?.settle || !railPull ? SETTLE_MS : 0}ms ease-out"
					on:click={closeOverlays}
				></button>
			{/if}
			<DrawerRightRail
				expanded={uiRight}
				pullStyles={rightPullStyles}
				overlay={railSwipes}
				{canOpenStream}
				{hasResponse}
				on:action
			/>
		</div>
	{/if}
</div>

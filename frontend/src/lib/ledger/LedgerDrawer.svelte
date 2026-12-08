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
	import { lineWrap, marasiConfig, prettify } from "../../stores";
	import { groupBuilding, jobsStore } from "../../stores/jobsStore";
	import { joinedResponseStore } from "../../stores/joinedResponseStore.js";
	import { RAW_ONLY } from "../../stores/trafficApi.js";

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

	// Marasi is still moving older pairs' prettified copies out of metadata;
	// the rail's Prettify button shows it as an amber dot.
	$: prettifiedMoving = groupBuilding($jobsStore, "prettified");

	// The pair (GetRawDetails): undefined while it loads, null when the read
	// failed. A newer pair's read wins, aborting the previous fetch so fast
	// arrow-key stepping never piles up body reads on Marasi's reader pool.
	// A small bounded LRU cache makes stepping back and forth between recent
	// pairs instant; entries invalidate when the row object changes (e.g. live
	// response or metadata/note update).
	const DETAILS_CACHE_MAX = 24;
	const DETAILS_CACHE_MAX_BYTES = 8 * 1024 * 1024;
	const detailsCache = new Map(); // id -> { row, full, details, size }
	let detailsCacheBytes = 0;

	function detailsByteSize(row) {
		if (!row) return 0;
		return (
			(row.Request?.Raw?.length ?? 0) +
			(row.Response?.Raw?.length ?? 0) +
			(row.Response?.RawBytes?.byteLength ?? 0) +
			(row.Prettified?.Request?.length ?? 0) +
			(row.Prettified?.Response?.length ?? 0)
		);
	}

	function cacheDetails(id, pairRow, full, value) {
		const key = String(id);
		const prev = detailsCache.get(key);
		if (prev) {
			detailsCacheBytes -= prev.size;
			detailsCache.delete(key);
		}
		const size = detailsByteSize(value);
		if (size > DETAILS_CACHE_MAX_BYTES / 2) return;
		detailsCache.set(key, { pairRow, full, details: value, size });
		detailsCacheBytes += size;
		while (detailsCache.size > DETAILS_CACHE_MAX || detailsCacheBytes > DETAILS_CACHE_MAX_BYTES) {
			const oldestKey = detailsCache.keys().next().value;
			const oldest = detailsCache.get(oldestKey);
			detailsCacheBytes -= oldest.size;
			detailsCache.delete(oldestKey);
		}
	}

	function cachedDetails(id, pairRow, full) {
		const key = String(id);
		const entry = detailsCache.get(key);
		if (!entry) return null;
		if (entry.pairRow !== pairRow) {
			detailsCacheBytes -= entry.size;
			detailsCache.delete(key);
			return null;
		}
		if (full && !entry.full) return null;
		// Refresh LRU position.
		detailsCache.delete(key);
		detailsCache.set(key, entry);
		return entry.details;
	}

	let details;
	let detailsFor = null;
	let detailsFull = false;
	let detailsAbort = null;
	onDestroy(() => detailsAbort?.abort());
	$: loadDetails(pair, $prettify);
	async function loadDetails(pairRow, full) {
		const id = pairRow.ID;
		const moved = !sameID(detailsFor, id);
		if (!moved && (detailsFull || !full)) return;
		detailsFor = id;
		detailsFull = full;
		detailsAbort?.abort();
		detailsAbort = null;
		const hit = cachedDetails(id, pairRow, full);
		if (hit) {
			store.noteFullRead?.(id, hit);
			details = hit;
			if (sameID(noteFor, id) && note === null && hit.Note !== undefined) note = hit.Note ?? "";
			return;
		}
		if (moved) details = undefined;
		const controller = new AbortController();
		detailsAbort = controller;
		const row = await store
			.getDetails(id, full ? undefined : RAW_ONLY, { signal: controller.signal })
			.catch((error) => {
				if (isAborted(error)) return undefined;
				console.error("Reading the request failed:", error);
				return null;
			});
		if (row === undefined) return;
		if (row) {
			cacheDetails(id, pairRow, full, row);
			store.noteFullRead?.(id, row);
		}
		if (sameID(detailsFor, id) && detailsFull === full) {
			details = row ?? null;
			// GET /traffic/{id} already includes the pair's note, so a pair
			// without has_note avoids a redundant GET /notes/{id} round trip.
			if (sameID(noteFor, id) && note === null) note = row?.Note ?? "";
		}
	}

	// The pair's note, null while it loads. It is read again whenever the
	// row is (a bulk note change or another client's note event makes a new
	// row). While the note is open here, the editor holds it: another
	// client's text replaces it only when nothing typed is waiting to save,
	// and `noteVersion` then starts the editor again from it.
	let note = null;
	let noteFor = null;
	let noteVersion = 0;
	// The open note's save state: "saved", "unsaved", "saving" or "failed".
	// The rail's note button and narrow Note tab show it.
	let noteStatus = "saved";
	$: reloadNote(pair);
	async function reloadNote(row) {
		const id = row.ID;
		const samePair = sameID(noteFor, id);
		const editing = () => (isNarrow || pane === "note") && sameID(noteFor, id) && note !== null;
		if (editing() && noteStatus !== "saved") return;
		if (!samePair) {
			note = null;
			noteStatus = "saved";
		}
		noteFor = id;
		// On initial selection of a pair without a note, loadDetails already
		// fetches the note in the single GET /traffic/{id} call — skip the
		// extra GET /notes/{id} round trip.
		if (!samePair && row.Metadata?.has_note != 1) {
			if (sameID(details?.Request?.ID, id)) note = details.Note ?? "";
			return;
		}
		const text = (await store.getNote(id).catch((error) => {
			console.error("Reading the note failed:", error);
			return "";
		})) ?? "";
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
	// the lane's colour by pane, which marks the Prettify controls.
	let prettifyHidesIn = {};
	const onPrettifyHides = (pane, color) => {
		if ((prettifyHidesIn[pane] ?? null) !== color) prettifyHidesIn = { ...prettifyHidesIn, [pane]: color };
	};
	$: prettifyHides = prettifyHidesIn.request || prettifyHidesIn.response || null;
	const prettifyOff = () => prettify.set(false);
	$: bodies = drawerBodies(details, { prettify: $prettify, incomingResponse, joinedResponse: $joined });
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
	// Wrap lines is on but a shown long string stopped an editor wrapping;
	// the rail's Wrap lines button shows it as an amber dot.
	let requestPaused = false;
	let responsePaused = false;
	$: wrapPaused =
		requestPaused || ((isNarrow || pane === null) && responseMode !== "render" && hasResponseBody && responsePaused);

	// Find and Copy for each editor sit in its header: the pane bar's two
	// halves, or on a phone the command strip beside the arrows, for the open
	// slide. Find is off while a side shows no editor (loading, Render).
	let requestBox;
	let responseBox;
	let drawerEl;
	let slide = SWIPE_PANES[0];
	$: findable = paneFindable({ details, note, metadata, responseMode, hasResponseBody });
	$: requestFindable = findable.request;
	$: rightFindable = findable[pane ?? "response"];
	$: slideFindable = findable[slide];
	$: slideHeader = paneHeaderState({
		pane: slide === "note" || slide === "metadata" ? slide : null,
		metadataBody: metadata,
		hasResponse,
		hasNote,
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
	const trackSlides = () => [...(drawerEl?.querySelectorAll(".ledger-drawer-mobile-track > *") ?? [])];
	function stopFindWatch() {
		findWatch?.disconnect();
		findWatch = null;
		findMaximised = false;
	}
	function watchFindClose() {
		findWatch?.disconnect();
		findWatch = new MutationObserver(() => {
			if (trackSlides().some(findOpenIn)) return;
			const restore = findMaximised && maximised;
			stopFindWatch();
			if (restore) dispatch("maximise");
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
	function railStart(event) {
		railTouch = null;
		if (!railSwipes || !railBody || railPull || event.touches.length !== 1) return;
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
	}
	function railMove(event) {
		if (!railTouch || event.touches.length !== 1) return;
		const { clientX: x, clientY: y } = event.touches[0];
		const step = movePager(railTouch.gesture, { x, y, time: performance.now() });
		const { side } = railTouch;
		railTouch = { side, gesture: step.gesture };
		if (step.gesture.axis === "y") return (railTouch = null);
		if (!step.preventDefault) return;
		const gesture = facing(side, step.gesture);
		const open = side === "left" ? uiLeft : uiRight;
		const mode = railPull?.mode ?? pullMode(gesture, !open);
		if (!mode) return (railTouch = null);
		if (event.cancelable) event.preventDefault();
		railPull = { side, mode, dx: gesture.dx, settle: null };
	}
	function railEnd() {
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

<!-- On the window: a touch on a rail's edge can be handed to a neighbour outside the drawer. -->
<svelte:window
	on:touchstart|passive={railStart}
	on:touchmove|nonpassive={railMove}
	on:touchend|passive={railEnd}
	on:touchcancel|passive={railCancel}
/>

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
			title={leftCornerOpen ? "Collapse the details" : isNarrow && prettifyHides ? `Show the details. ${PRETTIFY_HIDES}` : "Show the details"}
			aria-label={leftCornerOpen ? "Collapse the details" : "Show the details"}
			aria-expanded={leftCornerOpen}
			on:click={toggleLeftCorner}
		>
			{#if leftCornerOpen}<PanelLeftClose size={14} />{:else}<PanelLeftOpen size={14} />{/if}
			{#if isNarrow && prettifyHides && !leftCornerOpen}
				<span class="ledger-drawer-prettify-hides absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full" style="background: {prettifyHides}"></span>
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
			{bodies}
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
			{prettifyHides}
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
			indexing={prettifiedMoving}
			{wrapPaused}
			{pane}
			leftOpen={uiLeft}
			rightOpen={uiRight}
			bind:slide
			bind:prettify={$prettify}
			bind:wrap={$lineWrap}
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
				indexing={prettifiedMoving}
				{wrapPaused}
				{findings}
				{testCases}
				{match}
				{prettifyHides}
				{pane}
				{timing}
				bind:prettify={$prettify}
				bind:wrap={$lineWrap}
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
					{noteStatus}
					{indexCut}
					{requestFindable}
					{rightFindable}
					on:find={(e) => findIn(e.detail)}
					on:pane={(e) => (pane = e.detail)}
					on:action
					on:copymetadata={copyMetadata}
					on:copynote={copyNote}
				/>
				<div class="flex min-h-0 flex-1">
					<div bind:this={requestBox} class="ledger-drawer-request {paneBox} flex flex-col">
						<DrawerEditorPane
							kind="request"
							{details}
							{bodies}
							{syntaxMode}
							wrap={$lineWrap}
							{match}
							prettify={$prettify}
							on:prettifyhides={(e) => onPrettifyHides("request", e.detail)}
							on:prettify={prettifyOff}
							on:suspend={(e) => (requestPaused = e.detail)}
						/>
					</div>
					<div bind:this={responseBox} class="ledger-drawer-response {paneBox} flex flex-col border-l border-surface-300-600-token">
						<DrawerEditorPane
							kind={pane ?? "response"}
							{details}
							{bodies}
							{syntaxMode}
							wrap={$lineWrap}
							{match}
							prettify={$prettify}
							on:prettifyhides={(e) => onPrettifyHides("response", e.detail)}
							on:prettify={prettifyOff}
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

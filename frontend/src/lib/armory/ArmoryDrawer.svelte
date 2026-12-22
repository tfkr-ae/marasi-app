<script>
	// The Armory drawer: the open pair's request and response side by side in
	// the Ledger's 11px editors (request over response when the panes are
	// narrow), with the rail (or, expanded, the details
	// column) on the left. It fills the box the page gives it, inside the
	// workspace right of the dock. The `details` slot passes through to the
	// expanded column.
	import { onDestroy } from "svelte";
	import PaneTabs from "../components/PaneTabs.svelte";
	import { readSide } from "../ledger/copiedText.js";
	import PaneToggles from "../components/PaneToggles.svelte";
	import ShownText from "../prettify/ShownText.svelte";
	import { createShownText } from "../prettify/shownText.js";
	import { drawerBodies, pairTiming } from "../ledger/drawer.js";
	import { sameID } from "../ledger/pairs.js";
	import { pairURL } from "../ledger/rowMenu.js";
	import { marasiConfig, paneWrap, prettify } from "../../stores";
	import { ledgerStore } from "../../stores/ledgerStore";
	import { joinedResponseStore } from "../../stores/joinedResponseStore.js";
	import ArmoryDrawerRail from "./ArmoryDrawerRail.svelte";
	import ResponseModeToggle from "../render/ResponseModeToggle.svelte";
	import ResponseRenderPane from "../render/ResponseRenderPane.svelte";
	import PairNote from "../components/PairNote.svelte";
	import ResponseNoteSwitch from "../components/ResponseNoteSwitch.svelte";
	import { observeSize } from "../observeSize.js";

	/** The open pair's traffic row, and its request number. */
	export let pair;
	export let number;
	export let maximised = false;
	/** Whether the details column shows instead of the rail. */
	export let expanded = false;
	/** "raw" | "render" for the response pane; sticky across pairs in a run. */
	export let responseMode = "raw";
	export let onClose = () => {};
	/** Whether Previous and Next request have a pair to open. */
	export let canPrevious = true;
	export let canNext = true;
	export let onStep = (delta) => {};
	export let onMaximise = () => {};
	/** Writes `text` to the clipboard ("" when it couldn't be read); `what` says which copy it is. */
	export let onCopy = (text, what) => {};
	/** The Actions click; its currentTarget anchors the row menu. */
	export let onActions = (event) => {};

	$: hasResponse = Number(pair.StatusCode) > 0;

	// The full pair (ledgerStore.getDetails): undefined while it loads, null
	// when the read failed. It is read again when the response arrives; a
	// newer pair's read wins.
	let details;
	let detailsFor = null;
	let detailsAnswered = false;
	let read = 0;
	$: loadDetails(pair.ID, hasResponse);
	function loadDetails(id, answered) {
		const moved = !sameID(detailsFor, id);
		if (!moved && detailsAnswered === answered) return;
		detailsFor = id;
		detailsAnswered = answered;
		if (moved) details = undefined;
		const current = ++read;
		ledgerStore
			.getDetails(id)
			.catch((error) => {
				console.error("Reading the request failed:", error);
				return null;
			})
			.then((row) => {
				if (current === read) details = row ?? null;
			});
	}

	const joined = joinedResponseStore.createPreview();
	onDestroy(() => joined.destroy());
	$: pairDetails = sameID(details?.Request?.ID, pair?.ID) ? details : null;
	$: joined.sync({
		id: pair?.ID,
		active: pair?.ID != null,
		hasResponse: Boolean(hasResponse || pairDetails?.Response?.Raw),
		sources: [pair?.Streamed, pairDetails?.Streamed, pairDetails?.Metadata?.streamed],
	});

	/** Copies the pair's URL, or what its request or response pane shows. */
	export async function copy(what) {
		if (what === "url") return onCopy(pairURL(pair), what);
		if (what === "response" && !hasResponse) return;
		const text = (what === "request" ? requestShown : responseShown).textFor(pair.ID);
		if (text) return onCopy(text, what);
		// Copied before the panes have the pair: its raw text, read now.
		const read = await readSide(pair.ID, what, ledgerStore.getDetails);
		if (read) onCopy(read.text ?? "", what, read.error);
	}

	// The raw text of each side, and what its pane shows of it.
	$: bodies = drawerBodies(pairDetails, { joinedResponse: $joined });
	const requestShown = createShownText();
	const responseShown = createShownText();
	onDestroy(() => {
		requestShown.destroy();
		responseShown.destroy();
	});
	$: requestShown.sync({ id: pair.ID, text: bodies.request, on: $prettify.request });
	$: responseShown.sync({ id: pair.ID, text: bodies.response, on: $prettify.response });
	// Per side, whether a shown long string stopped the lines wrapping.
	let requestPaused = false;
	let responsePaused = false;
	$: syntaxMode = $marasiConfig.SyntaxMode;
	$: canRenderResponse = hasResponse || Boolean(bodies.response);

	/** Toggles the response pane between Raw HTTP and Rendered preview. */
	export function toggleRender() {
		if (!canRenderResponse) return;
		showSide("response");
		responseMode = responseMode === "render" ? "raw" : "render";
	}

	/** Shows the pair's note in the response's place, or the response again. */
	export function toggleNote() {
		const next = sidePane === "note" ? "response" : "note";
		sidePane = next;
		narrowPane = next;
	}

	const message = "p-3 text-2xs opacity-50";
	const paneBox = "relative min-h-0 min-w-0 flex-1 flex flex-col bg-white dark:bg-[#282c34]";
	const paneBar =
		"flex h-6 flex-none items-center justify-between gap-2 border-b border-surface-300-600-token bg-surface-50 pl-2.5 dark:bg-surface-900";

	// Below this width the panes stack, so each editor keeps the full width.
	const STACK_BELOW = 480;
	let panesWidth = Infinity;
	$: stacked = panesWidth < STACK_BELOW;
	// The pane on show when the screen is too narrow for both (PaneTabs), and
	// which of Response and Note shows beside the request otherwise.
	let narrowPane = "request";
	let sidePane = "response";
	$: if (narrowPane !== "request") sidePane = narrowPane;
	function showSide(pane) {
		sidePane = pane;
		if (narrowPane !== "request") narrowPane = pane;
	}
	let noteStatus = "saved";
	let hasNote = false;
</script>

<div class="armory-drawer flex h-full min-h-0 bg-surface-50 text-2xs dark:bg-surface-900">
	<ArmoryDrawerRail
		{pair}
		{number}
		{expanded}
		{maximised}
		timing={pairTiming(pair)}
		onExpand={(value) => (expanded = value)}
		{onClose}
		{onMaximise}
		{onStep}
		{canPrevious}
		{canNext}
		onCopy={copy}
		{onActions}
	>
		<svelte:fragment slot="details"><slot name="details" /></svelte:fragment>
	</ArmoryDrawerRail>
	<div class="flex min-h-0 min-w-0 flex-1 flex-col">
	<PaneTabs
		tabs={[
			{ id: "request", label: "Request" },
			{ id: "response", label: "Response" },
			{ id: "note", label: "Note" },
		]}
		bind:active={narrowPane}
	/>
	<div
		class="armory-drawer-panes flex min-h-0 min-w-0 flex-1 {stacked ? 'flex-col' : ''}"
		data-stacked={stacked}
		use:observeSize={{ onWidth: (w) => (panesWidth = w) }}
	>
		<div class="armory-drawer-request {paneBox}" class:pane-off={narrowPane !== "request"} data-pane-side="request">
			<div class={paneBar}>
				<div class="flex min-w-0 items-center gap-1.5">
					<span class="h-1.5 w-1.5 flex-none rounded-full bg-primary-500" aria-hidden="true"></span>
					<span class="text-3xs font-semibold uppercase tracking-wider opacity-80">Request</span>
				</div>
				<PaneToggles side="request" context="armory.drawer" prettifiable={!$requestShown.chunked} wrapPaused={requestPaused} />
			</div>
			<div class="relative min-h-0 flex-1 pt-[3px]">
				{#if details === undefined}
					<p class={message}>Loading…</p>
				{:else if details === null}
					<p class={message}>Couldn't read this request.</p>
				{:else}
					<ShownText
						findKey="armory:request"
						shown={$requestShown}
						onAnyway={requestShown.prettifyAnyway}
						{syntaxMode}
						wrap={$paneWrap.request}
						on:suspend={(e) => (requestPaused = e.detail)}
					/>
				{/if}
			</div>
		</div>
		<div
			class="armory-drawer-response {paneBox} border-surface-300-600-token {stacked
				? 'border-t'
				: 'border-l'}"
			class:pane-off={narrowPane === "request"}
			data-pane-side={sidePane === "note" ? null : "response"}
		>
			<div class="{paneBar} !pl-0">
				<ResponseNoteSwitch active={sidePane} {hasNote} {noteStatus} on:change={(event) => showSide(event.detail)} />
				{#if sidePane === "note"}
					{#if noteStatus !== "saved"}
						<span class="pr-2.5 text-3xs {noteStatus === 'failed' ? 'text-error-500' : 'text-warning-500'}" role="status"
							>{noteStatus === "failed" ? "Not saved" : noteStatus === "saving" ? "Saving…" : "Edited"}</span
						>
					{/if}
				{:else}
					<div class="flex flex-none items-center gap-1.5 self-stretch">
						{#if canRenderResponse}
							<ResponseModeToggle bind:mode={responseMode} actionId="armory.drawer.toggle-render" />
						{/if}
						<PaneToggles
							side="response"
							context="armory.drawer"
							prettifiable={!$responseShown.chunked}
							wrapPaused={responsePaused && responseMode !== "render"}
							disabled={responseMode === "render"}
						/>
					</div>
				{/if}
			</div>
			<div class="armory-drawer-note relative min-h-0 flex-1 pt-[3px]" class:hidden={sidePane !== "note"}>
				<PairNote id={pair?.ID ?? null} findKey="armory:note" bind:status={noteStatus} bind:hasNote />
			</div>
			<div class="relative flex min-h-0 flex-1 flex-col {responseMode === 'render' ? '' : 'pt-[3px]'}" class:hidden={sidePane === "note"}>
				{#if details === undefined}
					<p class={message}>Loading…</p>
				{:else if responseMode === "render" && canRenderResponse}
					<ResponseRenderPane
						rawBytes={$joined != null ? null : (pairDetails?.Response?.RawBytes ?? null)}
						rawText={bodies.response}
						contentType={pairDetails?.Response?.ContentType ?? pair?.ContentType ?? ""}
						statusCode={pairDetails?.Response?.StatusCode ?? pair?.StatusCode ?? 0}
						truncated={Boolean(pairDetails?.Metadata?.body_cut_short || pairDetails?.Metadata?.body_too_large)}
						onShowRaw={() => (responseMode = "raw")}
					/>
				{:else if bodies.response}
					<ShownText
						findKey="armory:response"
						shown={$responseShown}
						onAnyway={responseShown.prettifyAnyway}
						{syntaxMode}
						wrap={$paneWrap.response}
						on:suspend={(e) => (responsePaused = e.detail)}
					/>
				{:else if details !== null}
					<p class={message}>Waiting for the response…</p>
				{/if}
			</div>
		</div>
	</div>
</div>
</div>

<style>
	/* The mobile layout (html.mobile, lib/platform.js). The selectors are
	   global, as app.css's shared mobile rules are, so they weigh the same
	   against Skeleton's and Tailwind's classes. */
	@media (max-width: 40rem) {
		:global(html.mobile .armory-drawer-panes) {
			flex-direction: row !important;
		}
	}
</style>

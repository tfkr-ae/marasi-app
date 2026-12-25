<script>
	// A linked request and its response in the Ledger drawer's CodeMirror
	// editor, side by side or stacked. Prettify and wrapping
	// are each side's own, shared with the Ledger's panes (PaneToggles). Expand (the edit
	// modal's; the record view expands its whole evidence section instead)
	// opens the pair nearly full screen; Esc or a click outside closes only that, even over
	// a modal. A streamed pair or a WebSocket upgrade offers Messages, which
	// opens the Messages modal as the Ledger's Open messages does. The
	// response pane's Note tab shows the pair's note there, to read or edit.
	// On a phone, Request | Response | Note are tabs over a track that a
	// horizontal swipe pages (paneSwipe.js, as the Launchpad's panes), and
	// tapping the open Response tab flips Raw and Render, as the Ledger
	// drawer's does. A right-click in either editor offers the pair's
	// actions (pairMenu.js) after the selection's, as every pair editor does.
	import { createEventDispatcher, onDestroy } from "svelte";
	import { Code2, Eye, Maximize2, Radio, X } from "lucide-svelte";
	import { getModalStore } from "@skeletonlabs/skeleton";
	import { canOpenPairMessages, messagesModal } from "../messages/open.js";
	import { interceptModalEscape } from "../overlayIsolation.js";
	import ShownText from "../prettify/ShownText.svelte";
	import { createShownText } from "../prettify/shownText.js";
	import { drawerBodies } from "../ledger/drawer.js";
	import { sameID } from "../ledger/pairs.js";
	import { METHOD_CLASS, statusClass } from "../launchpad/format.js";
	import { marasiConfig, paneWrap, prettify } from "../../stores";
	import { joinedResponseStore } from "../../stores/joinedResponseStore.js";
	import PaneToggles from "../components/PaneToggles.svelte";
	import SendToChefButton from "../tools/cyberchef/SendToChefButton.svelte";
	import ResponseModeToggle from "../render/ResponseModeToggle.svelte";
	import ResponseRenderPane from "../render/ResponseRenderPane.svelte";
	import PairNote from "../components/PairNote.svelte";
	import ResponseNoteSwitch from "../components/ResponseNoteSwitch.svelte";
	import { noteIndicator } from "../ledger/drawerPresentation.js";
	import { phoneWidth } from "../platform.js";
	import { panesTakeSwipe, swipePanes } from "../paneSwipe.js";
	import { getToastStore } from "@skeletonlabs/skeleton";
	import { pairMenu } from "../pairEditorMenu.js";
	import { pairMenuFor, pairOfDetails } from "./pairMenu.js";
	import { runPairAction } from "./pairActions.js";
	import { pairURL } from "../ledger/rowMenu.js";
	import { chefShown } from "../platform.js";
	import { drawings, recipes } from "../tools/documents.js";
	import { launchpadStore } from "../../stores/launchpadStore";
	import { findingStore } from "../../stores/findingStore";
	import { testCaseStore } from "../../stores/testCaseStore";

	/** The pair's ID. */
	export let id;
	/** Reads a pair in full (GetRawDetails), id -> Promise<row>. */
	export let read;
	/** The request above the response instead of beside it. */
	export let stack = false;
	/** Inside the expanded view, so no Expand of its own. */
	export let expanded = false;
	/** Offers its own Expand; off in the record view, whose evidence section expands whole. */
	export let expandable = true;
	/**
	 * Offers Messages; off inside a modal, which the Messages modal would
	 * queue behind. The editor menu leaves out New finding and New test case
	 * there too, for the same reason.
	 */
	export let messages = true;
	/** "raw" | "render" for the response pane; preserved when expanding. */
	export let responseMode = "raw";
	/** "response" or "note" in the response's place; preserved when expanding. */
	export let side = "response";

	let noteStatus = "saved";
	let hasNote = false;

	// The pane on show on a phone. It stays as the picked request changes, so
	// stepping through the requests keeps to their responses, say.
	const PHONE_PANES = [
		["request", "Request"],
		["response", "Response"],
		["note", "Note"],
	];
	let phonePane = 0;
	// In the Logbook record's phone tabs (not their full-screen sheet), a
	// swipe the tabs take moves only the tabs (panesTakeSwipe).
	const panesTake = (dx, target) => {
		const at = target?.closest ? target : target?.parentElement;
		const inTabs = !!at?.closest(".logbook-phone-pager") && !at.closest(".logbook-evidence-expanded");
		return panesTakeSwipe({ dx, paneIndex: phonePane, paneCount: PHONE_PANES.length, inTabs });
	};
	$: phone = $phoneWidth && !expanded;
	$: note = noteIndicator(noteStatus, hasNote);
	function tapPane(index) {
		if (index === 1 && phonePane === 1 && response) responseMode = responseMode === "render" ? "raw" : "render";
		phonePane = index;
	}

	/** The note in the response's place, or the response again (logbook.toggle-note). */
	export function toggleNote() {
		if (phone) phonePane = phonePane === 2 ? 1 : 2;
		else side = side === "note" ? "response" : "note";
	}

	/** Toggles the response pane between Raw HTTP and Rendered preview (logbook.toggle-render). */
	export function toggleRender() {
		if (!response && !bodies.response) return;
		if (phone) phonePane = 1;
		else side = "response";
		responseMode = responseMode === "render" ? "raw" : "render";
	}

	const modalStore = getModalStore();
	const toastStore = getToastStore();

	// The pair menu for the editors (pairEditorMenu.js): this pair once read.
	function editorMenu() {
		// Kept for the menu's life: another pair may load under it.
		const full = details;
		const pair = pairOfDetails(id, full);
		if (!pair) return null;
		const textFor = (part, raw) => (part === "request" ? requestShown : responseShown).textFor(pair.ID, raw);
		return {
			items: pairMenuFor(pair, {
				launchpads: $launchpadStore.launchpads,
				findings: $findingStore,
				testCases: $testCaseStore,
				drawings: $drawings,
				recipes: $recipes,
				chef: $chefShown,
				messages: canOpenMessages,
				records: messages,
			}),
			run: (action) => runPairAction(action, { pair, details: full, textFor, toastStore, modalStore, openMessages }),
			title: pair.Number ? `Request ${pair.Number}` : "Request",
			detail: `${pair.Method ?? ""} ${pairURL(pair)}`.trim(),
		};
	}
	// Tells the expanding pane that Messages opened, so it closes its
	// expanded view, which would cover the Messages modal.
	const dispatch = createEventDispatcher();

	let details;
	let readFailed = false;
	// Per pane, whether a shown long string stopped the lines wrapping.
	let paused = [false, false];
	let big = false;
	let loadingID = null;

	$: load(id);
	async function load(target) {
		loadingID = target;
		details = undefined;
		readFailed = false;
		paused = [false, false];
		try {
			const row = await read(target);
			if (String(loadingID) === String(target)) details = row;
		} catch {
			if (String(loadingID) === String(target)) {
				details = null;
				readFailed = true;
			}
		}
	}

	const joined = joinedResponseStore.createPreview();
	$: pairDetails = sameID(details?.Request?.ID, id) ? details : null;
	$: joined.sync({
		id,
		active: id != null,
		hasResponse: Boolean(pairDetails?.Response?.Raw || Number(pairDetails?.Response?.StatusCode) > 0),
		sources: [pairDetails?.Streamed, pairDetails?.Metadata?.streamed],
	});

	// The raw text of each side, and what its pane shows of it.
	$: bodies = drawerBodies(pairDetails, { joinedResponse: $joined });
	const requestShown = createShownText();
	const responseShown = createShownText();
	$: requestShown.sync({ id, text: bodies.request, on: $prettify.request });
	$: responseShown.sync({ id, text: bodies.response, on: $prettify.response });
	$: request = details?.Request;
	$: response = details?.Response;
	$: canOpenMessages = messages && Boolean(details) && canOpenPairMessages(details);

	function openMessages() {
		if (!details || $modalStore[0]) return;
		big = false;
		dispatch("messages");
		modalStore.trigger(messagesModal(id, { details }));
	}

	function onKeydown(event) {
		if (!big || event.key !== "Escape") return;
		event.preventDefault();
		event.stopImmediatePropagation();
		big = false;
	}

	// Inside a modal, overlay isolation takes Esc before the window
	// listener above; take it there while expanded.
	let releaseEscape = null;
	$: if (big && !releaseEscape) releaseEscape = interceptModalEscape(() => (big = false));
	$: if (!big && releaseEscape) {
		releaseEscape();
		releaseEscape = null;
	}
	onDestroy(() => {
		releaseEscape?.();
		joined.destroy();
		requestShown.destroy();
		responseShown.destroy();
	});
</script>

<svelte:window on:keydown|capture={onKeydown} />

{#if phone}
	<div class="logbook-pair-phone flex h-full min-h-0 flex-col" use:pairMenu={editorMenu}>
		<div class="flex h-8 flex-none items-stretch border-b border-surface-500/30 bg-surface-50 dark:bg-surface-900" role="tablist" aria-label="Pair panes">
			{#each PHONE_PANES as [pane, label], index (pane)}
				<button
					type="button"
					role="tab"
					aria-selected={phonePane === index}
					data-pane={pane}
					data-response-mode={pane === "response" && response ? responseMode : null}
					title={pane === "note" ? note.title : undefined}
					class="flex flex-1 items-center justify-center gap-1 border-b-2 text-3xs font-semibold uppercase tracking-wider {phonePane === index
						? 'border-primary-500 text-primary-500'
						: 'border-transparent opacity-55'}"
					on:click={() => tapPane(index)}
				>
					<span>{label}</span>
					{#if pane === "response" && response}
						<span class="flex-none" aria-hidden="true">{#if responseMode === "render"}<Eye size={12} />{:else}<Code2 size={12} />{/if}</span>
					{/if}
					{#if pane === "note" && note.dot}<span class="h-1.5 w-1.5 rounded-full {note.dot}" aria-hidden="true"></span>{/if}
				</button>
			{/each}
		</div>
		{#if phonePane < 2 || noteStatus !== "saved" || canOpenMessages}
			<div class="flex h-7 flex-none items-center gap-3 border-b border-surface-500/30 px-2 text-3xs">
				{#if phonePane === 2 && noteStatus !== "saved"}
					<span class={noteStatus === "failed" ? "text-error-500" : "text-warning-500"} role="status"
						>{noteStatus === "failed" ? "Not saved" : noteStatus === "saving" ? "Saving…" : "Edited"}</span
					>
				{/if}
				<span class="flex-1"></span>
				{#if canOpenMessages}<button
						type="button"
						class="logbook-pair-messages flex items-center gap-1 opacity-70 hover:opacity-100"
						title="Open messages"
						on:click={openMessages}><Radio size={11} />Messages</button
					>{/if}
				{#if phonePane < 2}
					<PaneToggles
						side={phonePane ? "response" : "request"}
						context="logbook"
						prettifiable={!(phonePane ? $responseShown : $requestShown).chunked}
						wrapPaused={paused[phonePane] && !(phonePane === 1 && responseMode === "render")}
						disabled={phonePane === 1 && responseMode === "render"}
					/>
				{/if}
			</div>
		{/if}
		<div
			class="logbook-pair-stage relative flex min-h-0 flex-1 overflow-hidden"
			style="--pane-index: {phonePane}"
			use:swipePanes={{ index: phonePane, count: PHONE_PANES.length, takes: panesTake, onChange: (next) => (phonePane = next) }}
		>
			{#each [0, 1] as i (i)}
				<section data-pane-side={i ? "response" : "request"} class="relative flex min-h-0 flex-col bg-white {i === 1 && responseMode === 'render' ? '' : 'pt-[3px]'} dark:bg-[#282c34]">
					{#if details === undefined}
						<p class="p-4 text-2xs opacity-50">Loading…</p>
					{:else if details === null}
						{#if !i}
							<div class="flex items-center gap-2 p-4 text-2xs opacity-60" role={readFailed ? "alert" : undefined}>
								<span>{readFailed ? "Couldn't read this request" : "Request not found"}</span>
								{#if readFailed}
									<button
										type="button"
										class="underline hover:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500"
										on:click={() => load(id)}>Retry</button
									>
								{/if}
							</div>
						{/if}
					{:else if i === 1 && responseMode === "render"}
						<ResponseRenderPane
							rawBytes={$joined != null ? null : (response?.RawBytes ?? null)}
							rawText={bodies.response}
							contentType={response?.ContentType ?? ""}
							statusCode={response?.StatusCode ?? 0}
							truncated={Boolean(details?.Metadata?.body_cut_short || details?.Metadata?.body_too_large)}
							onShowRaw={() => (responseMode = "raw")}
						/>
					{:else}
						{#key id}<ShownText
								findKey={i ? "logbook:response" : "logbook:request"}
								shown={i ? $responseShown : $requestShown}
								onAnyway={i ? responseShown.prettifyAnyway : requestShown.prettifyAnyway}
								syntaxMode={$marasiConfig.SyntaxMode}
								wrap={i ? $paneWrap.response : $paneWrap.request}
								on:suspend={(e) => (paused[i] = e.detail)}
							/>{/key}
					{/if}
				</section>
			{/each}
			<section class="logbook-pair-note relative flex min-h-0 flex-col bg-white pt-[3px] dark:bg-[#282c34]">
				<PairNote {id} findKey="logbook:note" bind:status={noteStatus} bind:hasNote />
			</section>
		</div>
	</div>
{:else}
	<div class="logbook-pair grid h-full min-h-0 gap-px bg-surface-500/30 {stack ? 'grid-rows-2' : 'grid-cols-2'}" use:pairMenu={editorMenu}>
		{#each ["Request", "Response"] as label, i (label)}
			<div class="flex min-h-0 min-w-0 flex-col bg-surface-50 dark:bg-surface-900" data-chef-pane data-pane-side={i === 0 ? "request" : side === "note" ? null : "response"}>
				<div
					class="flex h-7 flex-none items-center gap-3 border-b border-surface-500/30 px-2 text-3xs font-bold uppercase tracking-wider"
				>
					{#if i === 1}
						<span class="-ml-2 flex flex-1 self-stretch normal-case tracking-normal"
							><ResponseNoteSwitch bind:active={side} {hasNote} {noteStatus} /></span
						>
					{:else}
						<span class="flex-1 opacity-60">{label}</span>
					{/if}
					{#if i === 1 && side === "note"}
						{#if noteStatus !== "saved"}
							<span
								class="font-normal normal-case tracking-normal {noteStatus === 'failed' ? 'text-error-500' : 'text-warning-500'}"
								role="status">{noteStatus === "failed" ? "Not saved" : noteStatus === "saving" ? "Saving…" : "Edited"}</span
							>
						{/if}
					{/if}
					{#if i === 1 && response && side !== "note"}
						<ResponseModeToggle bind:mode={responseMode} actionId="logbook.toggle-render" />
					{/if}
					{#if !(i === 1 && side === "note")}
						<PaneToggles
							side={i ? "response" : "request"}
							context="logbook"
							prettifiable={!(i ? $responseShown : $requestShown).chunked}
							wrapPaused={paused[i] && !(i === 1 && responseMode === "render")}
							disabled={i === 1 && responseMode === "render"}
						/>
					{/if}
					{#if details && !(i === 1 && (responseMode === "render" || side === "note"))}<SendToChefButton />{/if}
					{#if i === 1}
						{#if canOpenMessages}<button
								type="button"
								class="logbook-pair-messages flex items-center gap-1 font-normal normal-case tracking-normal opacity-70 hover:opacity-100"
								title="Open messages"
								on:click={openMessages}><Radio size={11} />Messages</button
							>{/if}
						{#if expandable && !expanded}<button
								type="button"
								class="logbook-pair-expand flex items-center gap-1 font-normal normal-case tracking-normal opacity-70 hover:opacity-100"
								title="Expand"
								on:click={() => (big = true)}><Maximize2 size={11} />Expand</button
							>{/if}
					{/if}
				</div>
				{#if i === 1}
					<div class="logbook-pair-note relative min-h-0 flex-1 bg-white pt-[3px] dark:bg-[#282c34]" class:hidden={side !== "note"}>
						<!-- Read again when the expanded view, which edits it too, closes. -->
						{#key big}<PairNote {id} findKey="logbook:note" bind:status={noteStatus} bind:hasNote />{/key}
					</div>
				{/if}
				<div
					class="relative flex min-h-0 flex-1 flex-col bg-white {i === 1 && responseMode === 'render' ? '' : 'pt-[3px]'} dark:bg-[#282c34]"
					class:hidden={i === 1 && side === "note"}
				>
					{#if details === undefined}
						<p class="p-4 text-2xs opacity-50">Loading…</p>
					{:else if details === null}
						{#if !i}
							<div class="flex items-center gap-2 p-4 text-2xs opacity-60" role={readFailed ? "alert" : undefined}>
								<span>{readFailed ? "Couldn't read this request" : "Request not found"}</span>
								{#if readFailed}
									<button
										type="button"
										class="underline hover:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500"
										on:click={() => load(id)}>Retry</button
									>
								{/if}
							</div>
						{/if}
					{:else if i === 1 && responseMode === "render"}
						<ResponseRenderPane
							rawBytes={$joined != null ? null : (response?.RawBytes ?? null)}
							rawText={bodies.response}
							contentType={response?.ContentType ?? ""}
							statusCode={response?.StatusCode ?? 0}
							truncated={Boolean(details?.Metadata?.body_cut_short || details?.Metadata?.body_too_large)}
							onShowRaw={() => (responseMode = "raw")}
						/>
					{:else}
						{#key id}<ShownText
								findKey={i ? "logbook:response" : "logbook:request"}
								shown={i ? $responseShown : $requestShown}
								onAnyway={i ? responseShown.prettifyAnyway : requestShown.prettifyAnyway}
								syntaxMode={$marasiConfig.SyntaxMode}
								wrap={i ? $paneWrap.response : $paneWrap.request}
								on:suspend={(e) => (paused[i] = e.detail)}
							/>{/key}
					{/if}
				</div>
			</div>
		{/each}
	</div>
{/if}

{#if big}
	<!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
	<div
		class="logbook-pair-expanded fixed inset-0 z-[1000] flex items-center justify-center bg-surface-backdrop-token p-4"
		on:mousedown|self|stopPropagation={() => (big = false)}
	>
		<div class="card flex h-[92vh] w-[96vw] flex-col overflow-hidden rounded-none text-xs shadow-2xl bg-surface-50-800-token">
			<header class="flex h-10 flex-none items-center gap-2 border-b border-surface-500/30 px-3 font-mono text-2xs">
				{#if request}
					<span class="opacity-60">#{request.Number}</span>
					<span class="font-bold {METHOD_CLASS[request.Method] ?? ''}">{request.Method}</span>
					<span class="min-w-0 flex-1 truncate">{request.Host}{request.Path}</span>
					<span class={statusClass(response?.StatusCode)}>{response?.StatusCode || ""}</span>
				{:else}<span class="flex-1"></span>{/if}
				<button class="ml-2 p-1 opacity-60 hover:opacity-100" title="Close (Esc)" aria-label="Close" on:click={() => (big = false)}
					><X size={15} /></button
				>
			</header>
			<div class="min-h-0 flex-1"><svelte:self {id} {read} {messages} expanded bind:responseMode bind:side on:messages={() => (big = false)} /></div>
		</div>
	</div>
{/if}

<style>
	/* A phone's panes: one at a time on a track the tabs and a horizontal
	   swipe move (paneSwipe.js). While a finger drags, --swipe-dx follows it
	   with no transition. */
	:global(.logbook-pair-stage) {
		touch-action: pan-y;
	}
	:global(.logbook-pair-stage > section) {
		flex: 0 0 100%;
		transform: translate3d(calc(var(--pane-index, 0) * -100% + var(--swipe-dx, 0px)), 0, 0);
		transition: transform 250ms cubic-bezier(0.22, 1, 0.36, 1);
	}
	:global(.logbook-pair-stage[data-swiping] > section) {
		transition: none;
		will-change: transform;
	}
</style>

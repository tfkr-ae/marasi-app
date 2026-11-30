<script>
	// A linked request and its response in the Ledger drawer's CodeMirror
	// editor, side by side or stacked. Wrapping follows the app's Wrap lines
	// and Line wrapping, as the Ledger and Launchpad editors do, and a pane
	// says "Not wrapped" when a long line stops it. Expand opens the pair
	// nearly full screen; Esc or a click outside closes only that, even over
	// a modal. A streamed pair or a WebSocket upgrade offers Messages, which
	// opens the Messages modal as the Ledger's Open messages does. The
	// response pane's Note tab shows the pair's note there, to read or edit.
	import { createEventDispatcher, onDestroy } from "svelte";
	import { Maximize2, Radio, X } from "lucide-svelte";
	import { getModalStore } from "@skeletonlabs/skeleton";
	import { canOpenPairMessages, messagesModal } from "../messages/open.js";
	import { interceptModalEscape } from "../overlayIsolation.js";
	import DrawerEditor from "../ledger/DrawerEditor.svelte";
	import { drawerBodies } from "../ledger/drawer.js";
	import { sameID } from "../ledger/pairs.js";
	import { METHOD_CLASS, statusClass } from "../launchpad/format.js";
	import { lineWrap, marasiConfig, prettify } from "../../stores";
	import { joinedResponseStore } from "../../stores/joinedResponseStore.js";
	import { WRAP_SUSPENDED } from "../lineWrap.js";
	import SendToChefButton from "../tools/cyberchef/SendToChefButton.svelte";
	import ResponseModeToggle from "../render/ResponseModeToggle.svelte";
	import ResponseRenderPane from "../render/ResponseRenderPane.svelte";
	import PairNote from "../components/PairNote.svelte";
	import ResponseNoteSwitch from "../components/ResponseNoteSwitch.svelte";

	/** The pair's ID. */
	export let id;
	/** Reads a pair in full (GetRawDetails), id -> Promise<row>. */
	export let read;
	/** The request above the response instead of beside it. */
	export let stack = false;
	/** Inside the expanded view, so no Expand of its own. */
	export let expanded = false;
	/** Offers Messages; off inside a modal, which the Messages modal would queue behind. */
	export let messages = true;
	/** "raw" | "render" for the response pane; preserved when expanding. */
	export let responseMode = "raw";
	/** "response" or "note" in the response's place; preserved when expanding. */
	export let side = "response";

	let noteStatus = "saved";
	let hasNote = false;

	const modalStore = getModalStore();
	// Tells the expanding pane that Messages opened, so it closes its
	// expanded view, which would cover the Messages modal.
	const dispatch = createEventDispatcher();

	let details;
	// Per pane, whether a shown long string stopped the lines wrapping.
	let paused = [false, false];
	let big = false;
	let loadingID = null;

	$: load(id);
	async function load(target) {
		loadingID = target;
		details = undefined;
		paused = [false, false];
		const row = await read(target).catch(() => null);
		if (String(loadingID) === String(target)) details = row;
	}

	const joined = joinedResponseStore.createPreview();
	$: pairDetails = sameID(details?.Request?.ID, id) ? details : null;
	$: joined.sync({
		id,
		active: id != null,
		hasResponse: Boolean(pairDetails?.Response?.Raw || Number(pairDetails?.Response?.StatusCode) > 0),
		sources: [pairDetails?.Streamed, pairDetails?.Metadata?.streamed],
	});

	$: bodies = details ? drawerBodies(details, { prettify: $prettify, joinedResponse: $joined }) : { request: "", response: "" };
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
	});
</script>

<svelte:window on:keydown|capture={onKeydown} />

<div class="logbook-pair grid h-full min-h-0 gap-px bg-surface-500/30 {stack ? 'grid-rows-2' : 'grid-cols-2'}">
	{#each [["Request", bodies.request], ["Response", bodies.response]] as [label, text], i (label)}
		<div class="flex min-h-0 min-w-0 flex-col bg-surface-50 dark:bg-surface-900" data-chef-pane>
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
				{:else if paused[i] && !(i === 1 && responseMode === "render")}
					<span class="logbook-wrap-suspended font-normal normal-case tracking-normal opacity-60" title={WRAP_SUSPENDED}>Not wrapped</span>
				{/if}
				{#if i === 1 && response && side !== "note"}
					<ResponseModeToggle bind:mode={responseMode} />
				{/if}
				{#if details && !(i === 1 && (responseMode === "render" || side === "note"))}<SendToChefButton />{/if}
				{#if i === 1}
					{#if canOpenMessages}<button
							type="button"
							class="logbook-pair-messages flex items-center gap-1 font-normal normal-case tracking-normal opacity-70 hover:opacity-100"
							title="Open messages"
							on:click={openMessages}><Radio size={11} />Messages</button
						>{/if}
					{#if !expanded}<button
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
					{#key big}<PairNote {id} bind:status={noteStatus} bind:hasNote />{/key}
				</div>
			{/if}
			<div
				class="relative flex min-h-0 flex-1 flex-col bg-white {i === 1 && responseMode === 'render' ? '' : 'pt-[3px]'} dark:bg-[#282c34]"
				class:hidden={i === 1 && side === "note"}
			>
				{#if details === undefined}
					<p class="p-4 text-2xs opacity-50">Loading…</p>
				{:else if details === null}
					<p class="p-4 text-2xs opacity-60">{i ? "" : "Request not found"}</p>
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
					{#key id}<DrawerEditor
							value={text}
							lang="http"
							syntaxMode={$marasiConfig.SyntaxMode}
							wrap={$lineWrap}
							on:suspend={(e) => (paused[i] = e.detail)}
						/>{/key}
				{/if}
			</div>
		</div>
	{/each}
</div>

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
	/* The mobile layout (html.mobile, lib/platform.js). The selectors are
	   global, as app.css's shared mobile rules are, so they weigh the same
	   against Skeleton's and Tailwind's classes. */
	@media (max-width: 40rem) {
		/* The Logbook's linked request and response, one above the other. */
		:global(html.mobile .logbook-pair) {
			grid-template-columns: minmax(0, 1fr);
			grid-template-rows: repeat(2, minmax(0, 1fr));
		}
	}
</style>

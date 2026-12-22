<script>
	import { onMount } from "svelte";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { primaryVariant } from "../launchpad/format.js";
	import EditableText from "../prettify/EditableText.svelte";
	import PaneToggles from "./PaneToggles.svelte";
	import { payloadFormat } from "../websocket/presentation.js";
	import { editorVim } from "../editorVimApp.js";
	import { editorTheme } from "../editorTheme.js";
	import { findMemory } from "../editorFindMemory.js";
	import {
		ArrowDownLeft,
		ArrowUpRight,
		CornerLeftDown,
		Forward,
		ToggleLeft,
		ToggleRight,
	} from "lucide-svelte";
	import { marasiConfig, paneWrap } from "../../stores";
	import { appKeys } from "../editorKeys.js";
	import { longStrings } from "../longStrings.js";
	import { webSocketStore } from "../../stores/webSocketStore";
	import WebSocketMessageProperties from "./WebSocketMessageProperties.svelte";

	export let requestId;

	let payloadText = "";
	let heldText = "";
	let editorMessageId = null;

	$: queue = $webSocketStore.interceptionsByRequestId[requestId] || [];
	$: intercepted = queue[0] || null;
	$: loading =
		$webSocketStore.interceptionLoadingByRequestId[requestId] || false;
	$: processing =
		$webSocketStore.interceptionProcessingByRequestId[requestId] || false;
	$: error =
		$webSocketStore.interceptionErrorsByRequestId[requestId] || "";
	$: interceptEnabled = $webSocketStore.wsInterceptEnabled;

	const opcodeLabel = {
		0: "continuation",
		1: "text",
		2: "binary",
		8: "close",
		9: "ping",
		10: "pong",
	};

	function decodePayload(payload) {
		if (!payload) return "";
		let bytes = payload;
		if (typeof bytes === "string") {
			try {
				const binary = atob(bytes);
				bytes = Uint8Array.from(binary, (char) =>
					char.charCodeAt(0),
				);
			} catch {
				return bytes;
			}
		} else if (Array.isArray(bytes)) {
			bytes = Uint8Array.from(bytes);
		}
		return bytes instanceof Uint8Array
			? new TextDecoder().decode(bytes)
			: String(payload);
	}

	function formatTime(value) {
		if (!value) return "";
		return new Date(value).toLocaleTimeString(undefined, {
			hour: "2-digit",
			minute: "2-digit",
			second: "2-digit",
			hour12: false,
		});
	}

	let editor;
	let prettify = { offered: false, prettified: false, pending: false };
	let wrapPaused = false;
	const onSuspend = (on) => (wrapPaused = on);
	const findExtensions = findMemory("websocket:checkpoint");
	$: side = intercepted?.Direction === "client" ? "request" : "response";
	$: theme = editorTheme($modeCurrent);
	$: extensions = [
		appKeys,
		...($marasiConfig.VimEnabled ? editorVim() : []),
		longStrings({ wrap: $paneWrap[side], mode: $marasiConfig.WrapMode, onSuspend }),
		...findExtensions,
	];
	/** Turns Prettify over for the message, an edit of its text. */
	export const togglePrettify = () => editor?.togglePrettify();
	/** Whether its Prettify button shows. */
	export const prettifyOffered = () => prettify.offered;
	/** Turns Wrap lines over for the message's side. */
	export const toggleWrap = () => intercepted && paneWrap.toggle(side);

	export function toggleIntercept() {
		if (!processing) webSocketStore.toggleIntercept();
	}

	export function forward() {
		if (intercepted && !processing) {
			editor?.cancelPrettify();
			// An unedited message goes on as its own bytes, which its text may not carry whole.
			webSocketStore.forwardInterception(requestId, payloadText === heldText ? null : payloadText);
		}
	}

	export function drop() {
		if (intercepted && !processing) {
			webSocketStore.dropInterception(requestId);
		}
	}

	onMount(() => {
		webSocketStore.populateInterception(requestId);
	});

	$: if ((intercepted?.ID ?? null) !== editorMessageId) {
		editorMessageId = intercepted?.ID ?? null;
		payloadText = heldText = intercepted ? decodePayload(intercepted.Payload) : "";
	}
</script>

<div class="flex h-full min-h-0 w-full flex-col">
	<div
		class="msg-bar flex h-10 shrink-0 items-center justify-between gap-3 border-b border-surface-500/30 bg-surface-100-800-token px-2 text-xs"
	>
		<span class="chip variant-soft-surface text-xs">
			{queue.length === 1
				? "1 message queued"
				: queue.length > 1
					? `${queue.length} messages queued`
					: "Queue empty"}
		</span>

		<div class="flex shrink-0 items-center gap-1">
			<button
				class="btn btn-sm {primaryVariant($modeCurrent)}"
				disabled={!intercepted || processing}
				on:click={forward}
			>
				<Forward size={14} class="mr-1" /> Forward
			</button>
			<button
				class="btn btn-sm !border-0 !ring-0 focus:!outline-none {interceptEnabled
					? 'variant-soft-success hover:variant-soft-success'
					: 'variant-soft-primary'}"
				disabled={processing}
				on:click={toggleIntercept}
			>
				{#if interceptEnabled}
					<ToggleRight size={14} class="mr-1" />
				{:else}
					<ToggleLeft size={14} class="mr-1" />
				{/if}
				Intercept {interceptEnabled ? "On" : "Off"}
			</button>
			<button
				class="btn btn-sm {primaryVariant($modeCurrent)}"
				disabled={!intercepted || processing}
				on:click={drop}
			>
				<CornerLeftDown size={14} class="mr-1" /> Drop
			</button>
		</div>
	</div>

	{#if error}
		<div
			class="shrink-0 border-b border-error-500/30 bg-error-500/10 px-3 py-1.5 text-xs text-error-500"
		>
			{error}
		</div>
	{/if}

	{#if intercepted}
		<div
			class="msg-bar flex h-10 shrink-0 items-center gap-3 border-b border-surface-500/30 px-3 font-mono text-xs"
		>
			<span class="inline-flex items-center gap-1.5">
				{#if intercepted.Direction === "client"}
					<ArrowUpRight size={15} class="text-primary-500" />
					Client to server
				{:else}
					<ArrowDownLeft size={15} class="text-secondary-500" />
					Server to client
				{/if}
			</span>
			<span class="chip variant-soft-surface text-xs">
				{opcodeLabel[intercepted.Opcode] ?? intercepted.Opcode}
			</span>
			<span class="flex-1 opacity-60">{formatTime(intercepted.CreatedAt)}</span>
			<PaneToggles
				{side}
				context="websocket.checkpoint"
				prettifiable={prettify.offered}
				prettified={prettify.prettified}
				busy={prettify.pending}
				on:prettify={togglePrettify}
				{wrapPaused}
			/>
		</div>

		<WebSocketMessageProperties message={intercepted} />

		<div class="min-h-0 flex-1 overflow-auto">
			<EditableText
				bind:this={editor}
				bind:status={prettify}
				id="modal:{intercepted.ID}"
				value={payloadText}
				format={payloadFormat(intercepted, payloadText)}
				on:change={(event) => (payloadText = event.detail)}
				class="h-full w-full text-xs"
				{theme}
				{extensions}
			/>
		</div>
	{:else if loading}
		<div class="flex min-h-0 flex-1 items-center justify-center text-xs opacity-60">
			Loading interception queue…
		</div>
	{:else}
		<div class="flex min-h-0 flex-1 items-center justify-center text-xs opacity-60">
			No WebSocket messages in the interception queue
		</div>
	{/if}
</div>

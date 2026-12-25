<script>
	import { getToastStore, modeCurrent } from "@skeletonlabs/skeleton";
	import { primaryVariant } from "../launchpad/format.js";
	import EditableText from "../prettify/EditableText.svelte";
	import PaneToggles from "./PaneToggles.svelte";
	import { payloadFormat } from "../websocket/presentation.js";
	import { editorVim } from "../editorVimApp.js";
	import { editorTheme } from "../editorTheme.js";
	import { findMemory } from "../editorFindMemory.js";
	import { Send } from "lucide-svelte";
	import { isSuperseded } from "../service/errors.js";
	import { marasiConfig, paneWrap } from "../../stores";
	import { appKeys } from "../editorKeys.js";
	import { longStrings } from "../longStrings.js";
	import {
		webSocketStore,
		wsInjectDraft,
	} from "../../stores/webSocketStore";
	import {
		INJECT_OPCODES,
		draftOpcode,
		nextInjectOpcode,
		offersSendUncompressed,
	} from "../websocket/inject.js";

	import { toastDone, toastError } from "../toasts.js";
	export let requestId;

	const toastStore = getToastStore();

	let direction = "client";
	let opcode = 1;
	let encoding = "text";
	let payloadText = "";
	let appliedDraft = null;
	let injecting = false;
	let error = "";
	let neverCompress = false;

	$: connection = $webSocketStore.connectionsByRequestId[requestId];
	$: connectionOpen = connection?.State === "open";
	$: showSendUncompressed = offersSendUncompressed(connection, opcode);
	$: isBinaryOpcode = Number(opcode) === 2;

	$: if (
		$wsInjectDraft &&
		$wsInjectDraft.requestId === requestId &&
		$wsInjectDraft !== appliedDraft
	) {
		appliedDraft = $wsInjectDraft;
		direction = $wsInjectDraft.direction || "client";
		opcode = draftOpcode($wsInjectDraft.opcode);
		encoding = $wsInjectDraft.encoding === "hex" ? "hex" : "text";
		payloadText = $wsInjectDraft.payload || "";
	}

	let editor;
	let prettify = { offered: false, prettified: false, pending: false };
	let wrapPaused = false;
	const onSuspend = (on) => (wrapPaused = on);
	const findExtensions = findMemory("websocket:inject");
	$: side = direction === "client" ? "request" : "response";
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
	export const toggleWrap = () => paneWrap.toggle(side);

	export function toggleDirection() {
		direction = direction === "client" ? "server" : "client";
	}

	export function cycleOpcode() {
		opcode = nextInjectOpcode(opcode);
	}

	export async function inject() {
		if (injecting || !connectionOpen) return;
		injecting = true;
		editor?.cancelPrettify();
		error = "";
		try {
			await webSocketStore.inject(
				requestId,
				direction,
				Number(opcode),
				payloadText,
				showSendUncompressed && neverCompress,
				{ encoding: isBinaryOpcode ? encoding : "text" },
			);
			toastDone(toastStore, "WebSocket message injected");
		} catch (err) {
			// A connection switch stopped it: nothing to report.
			if (isSuperseded(err)) return;
			error = String(err);
			toastError(toastStore, "Failed to inject the WebSocket message");
		} finally {
			injecting = false;
		}
	}
</script>

<div class="flex h-full min-h-0 w-full flex-col">
	<div
		class="msg-bar flex h-10 shrink-0 items-center justify-between gap-2 border-b border-surface-500/30 bg-surface-100-800-token px-2 text-xs"
	>
		<div class="flex items-center gap-2">
			<label class="flex items-center gap-1.5 text-xs">
				<span class="opacity-60">Direction</span>
				<select
					class="select select-sm bg-white dark:bg-surface-700 border-0 ring-0 focus:border-0 focus:ring-0"
					bind:value={direction}
				>
					<option value="client"
						>Client to server</option
					>
					<option value="server"
						>Server to client</option
					>
				</select>
			</label>

			<label class="flex items-center gap-1.5 text-xs">
				<span class="opacity-60">Opcode</span>
				<select
					class="select select-sm bg-white dark:bg-surface-700 border-0 ring-0 focus:border-0 focus:ring-0"
					bind:value={opcode}
				>
					{#each INJECT_OPCODES as { value, label }}
						<option {value}>{label}</option>
					{/each}
				</select>
			</label>

			{#if isBinaryOpcode}
				<label class="flex items-center gap-1.5 text-xs">
					<span class="opacity-60">Payload</span>
					<select
						class="select select-sm bg-white dark:bg-surface-700 border-0 ring-0 focus:border-0 focus:ring-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500"
						bind:value={encoding}
					>
						<option value="text">UTF-8</option>
						<option value="hex">Hex</option>
					</select>
				</label>
			{/if}
		</div>

		<div class="flex items-center gap-1">
			<span
				class="chip text-xs {connectionOpen
					? 'variant-soft-success'
					: 'variant-soft-error'}"
			>
				{connectionOpen
					? "Connection Open"
					: "Connection Closed"}
			</span>
			<PaneToggles
				{side}
				context="websocket.inject"
				prettifiable={prettify.offered}
				prettified={prettify.prettified}
				busy={prettify.pending}
				on:prettify={togglePrettify}
				{wrapPaused}
			/>
			<button
				class="btn btn-sm {primaryVariant($modeCurrent)}"
				disabled={!connectionOpen || injecting}
				on:click={inject}
			>
				<Send size={14} class="mr-1" />
				{injecting ? "Injecting…" : "Inject"}
			</button>
		</div>
	</div>

	{#if showSendUncompressed}
		<label
			class="msg-bar flex shrink-0 items-center gap-2 border-b border-surface-500/30 px-3 py-1.5 text-xs"
		>
			<input
				type="checkbox"
				class="checkbox"
				bind:checked={neverCompress}
			/>
			Send uncompressed
			<span class="opacity-60"
				>— this connection uses permessage-deflate; by default
				Marasi compresses injected messages like the peer would.</span
			>
		</label>
	{/if}

	{#if error}
		<div
			class="shrink-0 border-b border-error-500/30 bg-error-500/10 px-3 py-1.5 text-xs text-error-500"
		>
			{error}
		</div>
	{/if}

	<div class="min-h-0 flex-1 overflow-auto">
		<EditableText
			bind:this={editor}
			bind:status={prettify}
			id="inject:{requestId}"
			value={payloadText}
			format={payloadFormat({ Opcode: Number(opcode) }, payloadText)}
			on:change={(event) => (payloadText = event.detail)}
			class="h-full w-full text-xs"
			{theme}
			{extensions}
		/>
	</div>
</div>

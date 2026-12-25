<script>
	// The WebSocket kind's Stream tab: the shared message table
	// (lib/messages/MessagesTable.svelte) with WebSocket's payload column,
	// row marks, opcode chip, Metadata toggle and Copy to Inject.
	import { getToastStore, modeCurrent } from "@skeletonlabs/skeleton";
	import { primaryVariant } from "../launchpad/format.js";
	import { Braces, Send } from "lucide-svelte";
	import { onDestroy } from "svelte";
	import { decodeBase64Bytes, decodeBase64Prefix, decodeUtf8 } from "../service/bytes.js";
	import {
		webSocketApi,
		webSocketStore,
		wsInjectDraft,
	} from "../../stores/webSocketStore";
	import { createMessageSearch, SEARCH_FIELDS } from "../messages/messageSearch.js";
	import MessageSearch from "../messages/MessageSearch.svelte";
	import { messageRow, payloadFormat } from "../websocket/presentation.js";
	import MessagesTable from "../messages/MessagesTable.svelte";
	import WebSocketMessageProperties from "./WebSocketMessageProperties.svelte";

	import { toastDone } from "../toasts.js";
	export let requestId;
	export let onOpenInject = () => {};
	/** The search the modal opens with (the Ledger query's message terms), or "". */
	export let search = "";

	const toastStore = getToastStore();

	let loading = true;
	let error = "";
	let selected = null;
	let view = "frame"; // "frame" | "metadata"
	let table;
	let searchBox;

	// While the search box has text, the list shows Marasi's matches, read
	// again as live messages arrive.
	const finder = createMessageSearch((q) => webSocketApi.SearchWebSocketMessages(requestId, q));
	if (search) finder.set(search, { now: true });
	onDestroy(() => finder.clear());

	$: all = $webSocketStore.messagesByRequestId[requestId] || [];
	$: searching = Boolean($finder.text.trim());
	$: if (searching && all.length) finder.refresh();
	$: messages = searching ? $finder.items : all;
	$: connectionState =
		$webSocketStore.connectionsByRequestId[requestId]?.State || "";

	const opcodeLabel = {
		0: "cont",
		1: "text",
		2: "binary",
		8: "close",
		9: "ping",
		10: "pong",
	};

	function formatMetadata(msg) {
		return JSON.stringify(msg?.Metadata || {}, null, 2);
	}

	const timeFormat = new Intl.DateTimeFormat(undefined, {
		hour: "2-digit",
		minute: "2-digit",
		second: "2-digit",
		hour12: false,
	});
	const timeCache = new Map();

	function formatPayload(msg, preview = false) {
		if (!msg?.Payload) return "";
		let bytes = msg.Payload;
		let truncatedByPrefix = false;
		if (typeof bytes === "string") {
			try {
				if (preview) {
					// Decode only the prefix needed for the table preview instead of
					// decoding multi-megabyte base64 frames on every render.
					const maxBytes = msg.Opcode === 2 || msg.IsBinary ? 33 : 320;
					const charsNeeded = Math.ceil(maxBytes / 3) * 4;
					truncatedByPrefix = bytes.length > charsNeeded;
					bytes = decodeBase64Prefix(bytes, maxBytes);
				} else {
					bytes = decodeBase64Bytes(bytes);
				}
			} catch {
				return bytes;
			}
		} else if (Array.isArray(bytes)) {
			bytes = Uint8Array.from(bytes);
		}
		if (!(bytes instanceof Uint8Array)) return String(msg.Payload);

		if (msg.Opcode === 8) {
			if (bytes.length < 2) return "close";
			const code = (bytes[0] << 8) | bytes[1];
			const reason = decodeUtf8(bytes.subarray(2));
			return reason ? `close ${code}: ${reason}` : `close ${code}`;
		}
		if (msg.Opcode === 2 || msg.IsBinary) {
			const hasMore = truncatedByPrefix || bytes.length > 32;
			const slice = preview && bytes.length > 32 ? bytes.subarray(0, 32) : bytes;
			const parts = new Array(slice.length);
			for (let i = 0; i < slice.length; i++) parts[i] = slice[i].toString(16).padStart(2, "0");
			const hex = parts.join(" ");
			return preview && hasMore ? `${hex} …` : hex;
		}
		const text = decodeUtf8(bytes);
		if (preview && (truncatedByPrefix || text.length > 80)) return text.slice(0, 80) + "…";
		return text;
	}

	function formatTime(value) {
		if (!value) return "";
		const key = String(value);
		const cached = timeCache.get(key);
		if (cached !== undefined) return cached;
		const formatted = timeFormat.format(new Date(value));
		if (timeCache.size > 1024) timeCache.clear();
		timeCache.set(key, formatted);
		return formatted;
	}

	function rowClass(msg) {
		const closeMessage = msg.Opcode === 8 ? "!bg-primary-500/10" : "";
		const dropped = msg.Metadata?.dropped
			? "line-through decoration-error-500/70"
			: "";
		return `${closeMessage} ${dropped} ${messageRow(msg).edgeClass}`;
	}

	// JSON, as metadata is, is laid out already.
	function detail(msg, shown) {
		if (shown === "metadata") return { text: formatMetadata(msg) };
		const text = formatPayload(msg);
		return { text, format: payloadFormat(msg, text) };
	}

	const columns = [
		{
			id: "payload",
			header: "Payload",
			cell: (msg) => formatPayload(msg, true),
		},
	];

	export function selectPreviousFrame() {
		table?.selectPrevious();
	}

	export function selectNextFrame() {
		table?.selectNext();
	}

	export function jumpToBottom() {
		table?.jumpToBottom();
	}

	export function togglePrettify() {
		table?.togglePrettify();
	}
	/** Whether the selected message has a Prettify button. */
	export const prettifyOffered = () => Boolean(table?.prettifyOffered());

	export function toggleWrap() {
		table?.toggleWrap();
	}

	export function focusSearch() {
		searchBox?.focus();
	}

	export function toggleView() {
		if (!selected) return;
		view = view === "frame" ? "metadata" : "frame";
	}

	export function copyToInject() {
		if (!selected) return;
		wsInjectDraft.set({
			requestId,
			direction: selected.Direction || "client",
			opcode: selected.Opcode ?? 1,
			payload: formatPayload(selected),
			encoding: selected.Opcode === 2 || selected.IsBinary ? "hex" : "text",
		});
		onOpenInject();
		toastDone(toastStore, "Copied to Inject");
	}

	async function load() {
		if (!requestId) return;
		loading = true;
		error = "";
		try {
			await webSocketStore.populate(requestId);
		} catch (err) {
			error = String(err);
		} finally {
			loading = false;
		}
	}

	const isOutgoing = (msg) => msg.Direction === "client";
	const rowTitle = (msg) => messageRow(msg).tooltip;
	const isInjected = (msg) => Boolean(msg.Metadata?.injected);

	$: if (requestId) load();
</script>

<MessagesTable
	bind:this={table}
	bind:selected
	{view}
	{messages}
	{error}
	{columns}
	{rowClass}
	{loading}
	emptyText={searching ? ($finder.ran ? "No matching messages" : "Searching…") : "No messages yet"}
	sourceKey={requestId}
	findKey="websocket:message"
	{isOutgoing}
	{rowTitle}
	{isInjected}
	{detail}
	context="websocket.stream"
>
	<svelte:fragment slot="listBar">
		<MessageSearch bind:this={searchBox} search={finder} fields={SEARCH_FIELDS.websocket} />
	</svelte:fragment>
	<svelte:fragment slot="summary" let:selected={message}>
		<span class="chip variant-soft-surface text-xs">
			{opcodeLabel[message.Opcode] ?? message.Opcode}
		</span>
		<span class="whitespace-nowrap">{formatTime(message.CreatedAt)}</span>
		<span class="opacity-60">{message.Direction}</span>
	</svelte:fragment>
	<svelte:fragment slot="status">
		{#if connectionState === "closed"}
			<span class="chip variant-soft-error text-xs">Connection Closed</span>
		{/if}
	</svelte:fragment>
	<svelte:fragment slot="actions">
		<button
			class="btn btn-sm {primaryVariant($modeCurrent)}"
			disabled={!selected}
			on:click={toggleView}
		>
			<Braces size={14} class="mr-1" />
			{view === "metadata" ? "View Message" : "Metadata"}
		</button>
		<button
			class="btn btn-sm {primaryVariant($modeCurrent)}"
			disabled={!selected}
			on:click={copyToInject}
		>
			<Send size={14} class="mr-1" /> Copy to Inject
		</button>
	</svelte:fragment>
	<svelte:fragment slot="properties" let:selected={message}>
		<WebSocketMessageProperties {message} />
	</svelte:fragment>
</MessagesTable>

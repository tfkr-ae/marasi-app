<script>
	// The WebSocket kind's Stream tab: the shared message table
	// (lib/messages/MessagesTable.svelte) with WebSocket's payload column,
	// row marks, opcode chip, Metadata toggle and Copy to Inject.
	import { getToastStore, modeCurrent } from "@skeletonlabs/skeleton";
	import { primaryVariant } from "../launchpad/format.js";
	import { Braces, ChevronsUp, Send } from "lucide-svelte";
	import { onDestroy } from "svelte";
	import { isSuperseded } from "../service/errors.js";
	import {
		webSocketApi,
		webSocketStore,
		wsInjectDraft,
	} from "../../stores/webSocketStore";
	import { createMessageSearch, SEARCH_FIELDS } from "../messages/messageSearch.js";
	import MessageSearch from "../messages/MessageSearch.svelte";
	import { formatWebSocketPayload } from "../websocket/payload.js";
	import { messageRow, messageRowNumber, payloadFormat } from "../websocket/presentation.js";
	import MessagesTable from "../messages/MessagesTable.svelte";
	import WebSocketMessageProperties from "./WebSocketMessageProperties.svelte";

	import { toastDone, toastError } from "../toasts.js";
	export let requestId;
	export let onOpenInject = () => {};
	/** The search the modal opens with (the Ledger query's message terms), or "". */
	export let search = "";

	const toastStore = getToastStore();

	let selected = null;
	let view = "frame"; // "frame" | "metadata"
	let table;
	let searchBox;
	let copyingToInject = false;

	// While the search box has text, the list shows Marasi's matches, read
	// again as live messages arrive.
	const finder = createMessageSearch((q) => webSocketApi.SearchWebSocketMessages(requestId, q));
	if (search) finder.set(search, { now: true });
	onDestroy(() => finder.clear());

	// First, so the state below is the read's from the start.
	$: if (requestId) webSocketStore.populate(requestId);
	$: all = $webSocketStore.messagesByRequestId[requestId] || [];
	$: fullReads = $webSocketStore.messageReadsByRequestId[requestId] || {};
	$: searching = Boolean($finder.text.trim());
	// By the newest message, so older ones landing don't search again.
	$: newest = all[all.length - 1]?.ID;
	$: if (searching && newest) finder.refresh();
	$: messages = searching ? $finder.items : all;
	// Older messages land before the ones shown until none are left; when
	// Marasi reports `message_count`, rows are numbered from the known total.
	$: history = $webSocketStore.historyByRequestId[requestId];
	$: connection = $webSocketStore.connectionsByRequestId[requestId];
	$: gap = Boolean(history?.hasMore) && all.length > 0 && !searching;
	$: numberOf = messageRowNumber({
		messages: all,
		total: connection?.MessageCount ?? null,
		hasMore: Boolean(history?.hasMore),
		searching,
	});
	$: onRetry = history?.error && !history?.loading ? () => webSocketStore.populate(requestId) : null;
	$: connectionState = connection?.State || "";

	$: selectedRead = selected ? fullReads[selected.ID] : null;
	$: loadingFull = Boolean(selected?.PayloadTruncated && !selectedRead?.message && !selectedRead?.error);
	$: fullError = selected?.PayloadTruncated && !selectedRead?.message ? (selectedRead?.error ?? "") : "";

	// Fetch the full payload on demand when a truncated message is selected.
	// Depends only on `requestId` and `selected` so a failed fetch doesn't
	// loop; re-selecting or clicking Retry tries again.
	$: if (requestId && selected?.PayloadTruncated) {
		webSocketStore.loadFullMessage(requestId, selected).catch(() => {});
	}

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

	function formatTime(value) {
		return value ? timeFormat.format(new Date(value)) : "";
	}

	function rowClass(msg) {
		const closeMessage = msg.Opcode === 8 ? "!bg-primary-500/10" : "";
		const dropped = msg.Metadata?.dropped
			? "line-through decoration-error-500/70"
			: "";
		return `${closeMessage} ${dropped} ${messageRow(msg).edgeClass}`;
	}

	// JSON, as metadata is, is laid out already. Reactive on `fullReads` so
	// selecting a truncated message updates the editor once the full payload lands.
	$: detail = (msg, shown) => {
		const resolved = fullReads[msg.ID]?.message ?? msg;
		if (shown === "metadata") return { text: formatMetadata(resolved) };
		if (resolved.PayloadTruncated) return { text: "", format: null };
		const text = formatWebSocketPayload(resolved);
		return { text, format: payloadFormat(resolved, text) };
	};

	const columns = [
		{
			id: "payload",
			header: "Payload",
			cell: (msg) => formatWebSocketPayload(msg, true),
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

	export async function copyToInject() {
		const target = (selected && fullReads[selected.ID]?.message) ?? selected;
		if (!target || copyingToInject) return;
		let resolved = target;
		if (target.PayloadTruncated) {
			copyingToInject = true;
			try {
				resolved = await webSocketStore.loadFullMessage(requestId, target);
			} catch (err) {
				if (!isSuperseded(err)) toastError(toastStore, "Failed to read the full WebSocket message", err);
				return;
			} finally {
				copyingToInject = false;
			}
			if (!resolved) return;
		}
		wsInjectDraft.set({
			requestId,
			direction: resolved.Direction || "client",
			opcode: resolved.Opcode ?? 1,
			payload: formatWebSocketPayload(resolved),
			encoding: resolved.Opcode === 2 || resolved.IsBinary ? "hex" : "text",
		});
		onOpenInject();
		toastDone(toastStore, "Copied to Inject");
	}

	const isOutgoing = (msg) => msg.Direction === "client";
	const rowTitle = (msg) => messageRow(msg).tooltip;
	const isInjected = (msg) => Boolean(msg.Metadata?.injected);
</script>

<MessagesTable
	bind:this={table}
	bind:selected
	{view}
	{messages}
	error={history?.error ?? ""}
	{onRetry}
	{columns}
	{rowClass}
	loading={Boolean(history?.loading) && all.length === 0}
	emptyText={searching ? ($finder.ran ? "No matching messages" : "Searching…") : history?.error ? "" : "No messages yet"}
	{numberOf}
	{gap}
	gapFirst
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
	<svelte:fragment slot="gap">
		{#if history?.loading}
			<div class="flex items-center justify-center py-2 text-xs opacity-70" aria-live="polite">
				Loading older messages…
			</div>
		{:else}
			<div class="flex justify-center p-2">
				<button
					class="btn btn-sm {primaryVariant($modeCurrent)}"
					on:click={() => webSocketStore.populate(requestId)}
				>
					<ChevronsUp size={14} class="mr-1" aria-hidden="true" />
					Retry
				</button>
			</div>
		{/if}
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
			type="button"
			class="btn btn-sm {primaryVariant($modeCurrent)}"
			disabled={!selected || copyingToInject}
			on:click={copyToInject}
		>
			<Send size={14} class="mr-1" aria-hidden="true" /> {copyingToInject ? "Loading…" : "Copy to Inject"}
		</button>
	</svelte:fragment>
	<svelte:fragment slot="properties" let:selected={message}>
		<WebSocketMessageProperties message={fullReads[message.ID]?.message ?? message} />
		{#if view === "frame" && loadingFull}
			<div class="shrink-0 border-b border-surface-500/30 px-3 py-1.5 text-xs text-dim-70" aria-live="polite">
				Loading full payload…
			</div>
		{:else if view === "frame" && fullError}
			<div
				class="flex shrink-0 items-center justify-between gap-2 border-b border-error-500/30 bg-error-500/10 px-3 py-1.5 text-xs text-error-500"
				role="alert"
			>
				<span class="min-w-0">{fullError}</span>
				<button
					type="button"
					class="btn btn-sm {primaryVariant($modeCurrent)}"
					on:click={() => webSocketStore.loadFullMessage(requestId, message).catch(() => {})}
				>
					Retry
				</button>
			</div>
		{/if}
	</svelte:fragment>
</MessagesTable>

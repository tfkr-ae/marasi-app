<svelte:options immutable />

<script>
	// The streamed pair kind's Messages tab: the shared message table
	// (MessagesTable.svelte) over the pair's stream messages in arrival
	// order, with a direction filter, chips for what happened to each
	// message, Load more (in the gap before the live tail, when one arrived
	// past the loaded messages), and a detail pane showing the protobuf text form
	// (or UTF-8 text, or read-only hex) with Raw and Metadata toggles.
	// Immutable: the store replaces what changes, so a live message doesn't
	// redraw the detail pane.
	import { onDestroy } from "svelte";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { Binary, Braces, ChevronsDown, Send } from "lucide-svelte";
	import { primaryVariant } from "../launchpad/format.js";
	import { streamedPairApi, streamedPairStore } from "../../stores/streamedPairStore.js";
	import MessagesTable from "./MessagesTable.svelte";
	import MessageSearch from "./MessageSearch.svelte";
	import { createMessageSearch, SEARCH_FIELDS } from "./messageSearch.js";
	import { detailOf, injectDraftOf, messageChips, messagePreview, messageSize, messageTime } from "./streamMessage.js";

	export let pairId;
	// Opens the Inject tab (Copy to Inject).
	export let onOpenInject = () => {};
	/** The search the modal opens with (the Ledger query's message terms), or "". */
	export let search = "";

	const FILTERS = [
		{ id: "all", label: "All" },
		{ id: "request", label: "↑ Request" },
		{ id: "response", label: "↓ Response" },
	];

	let filter = "all";
	let selected = null;
	let view = "text"; // "text" | "raw" | "metadata"
	let table;
	let searchBox;

	$: pair = $streamedPairStore.pairs[pairId];
	$: head = pair?.messages ?? [];
	// Live messages past the loaded ones, after the gap Load more fills
	// while older ones are left.
	$: tail = pair?.tail ?? [];
	$: hasMore = pair?.hasMore ?? false;
	$: numbers = new Map(head.map((m, i) => [m.ID, i + 1]));
	// A tail message's place isn't known while a gap is before it.
	$: tailNumbers = hasMore ? new Map() : new Map(tail.map((m, i) => [m.ID, head.length + i + 1]));
	const filterList = (list, f) => (f === "all" ? list : list.filter((m) => m.Direction === f));
	$: shownTail = filterList(tail, filter);
	// While the search box has text, the list shows Marasi's matches (read
	// again as live messages arrive), with no gap: the search reads them all.
	const finder = createMessageSearch((q) => streamedPairApi.search(pairId, q));
	if (search) finder.set(search, { now: true });
	onDestroy(() => finder.clear());
	$: searching = Boolean($finder.text.trim());
	$: if (searching && (head.length || tail.length)) finder.refresh();
	$: found = $finder.items;
	$: matches = filterList(found, filter);
	$: loaded = [...filterList(head, filter), ...shownTail];
	$: messages = searching ? matches : loaded;
	// Load more sits in the gap before the tail, or at the list's end.
	$: gapBefore = searching ? null : (shownTail[0]?.ID ?? null);
	$: details = pair?.details ?? {};
	$: if (selected) streamedPairStore.select(pairId, selected.ID);
	// Each direction's codec, from the pair's content types (null: unknown).
	$: codecs = pair?.codecs ?? {};
	$: detailFor = (message, v) => detailOf(message, details[message.ID], v, codecs[message.Direction] ?? null);
	$: shown = selected ? detailFor(selected, view) : null;

	// Hoisted stable callbacks so MessageRow's <svelte:options immutable />
	// skips re-rendering unchanged rows on every 100ms live batch.
	const directionOf = (m) => m.Direction;
	const isOutgoing = (m) => m.Direction === "request";
	const isInjected = (m) => Boolean(m.Metadata?.injected);
	const numberOf = (m) => numbers.get(m.ID) ?? tailNumbers.get(m.ID) ?? "";

	const columns = [
		{ id: "time", header: "Time", width: "w-28", cell: (m) => messageTime(m.CreatedAt) },
		{ id: "size", header: "Size", width: "w-20", cell: (m) => messageSize(m) },
		{ id: "message", header: "Message", cell: (m) => messagePreview(m) },
	];

	const rowClass = (m) => (m.Metadata?.dropped ? "line-through decoration-error-500/70 opacity-70" : "");

	export function selectPrevious() {
		table?.selectPrevious();
	}

	export function selectNext() {
		table?.selectNext();
	}

	export function jumpToBottom() {
		table?.jumpToBottom();
	}

	export function toggleMetadata() {
		if (selected) view = view === "metadata" ? "text" : "metadata";
	}

	export function copyToInject() {
		if (!selected) return;
		streamedPairStore.setDraft(pairId, injectDraftOf(selected, details[selected.ID]));
		onOpenInject();
	}

	export function togglePrettify() {
		table?.togglePrettify();
	}
	/** Whether the selected message has a Prettify button. */
	export const prettifyOffered = () => Boolean(table?.prettifyOffered());

	export function toggleWrap() {
		table?.toggleWrap();
	}

	export function toggleRaw() {
		if (selected) view = view === "raw" ? "text" : "raw";
	}

	export function focusSearch() {
		searchBox?.focus();
	}
</script>

<MessagesTable
	bind:this={table}
	bind:selected
	{view}
	{messages}
	loading={pair?.loading ?? true}
	error={pair?.error ?? ""}
	{columns}
	{rowClass}
	detail={detailFor}
	context="stream.messages"
	sourceKey={pairId}
	findKey="stream:message"
	{directionOf}
	{isOutgoing}
	{isInjected}
	{numberOf}
	gap={hasMore && !searching}
	emptyText={searching ? ($finder.ran ? "No matching messages" : "Searching…") : "No messages yet"}
	{gapBefore}
	rowChips={messageChips}
>
	<svelte:fragment slot="listBar">
		<MessageSearch bind:this={searchBox} search={finder} fields={SEARCH_FIELDS.stream} />
		<!-- One unit, so a narrow bar wraps the whole filter below the search. -->
		<div class="flex shrink-0 gap-1">
			{#each FILTERS as option (option.id)}
				<button
					class="btn btn-sm {filter === option.id ? primaryVariant($modeCurrent) : ''}"
					aria-pressed={filter === option.id}
					on:click={() => (filter = option.id)}>{option.label}</button
				>
			{/each}
		</div>
	</svelte:fragment>
	<svelte:fragment slot="gap">
		<div class="flex justify-center p-2">
			<button
				class="btn btn-sm {primaryVariant($modeCurrent)}"
				disabled={pair.loadingMore}
				on:click={() => streamedPairStore.loadMore(pairId)}
			>
				<ChevronsDown size={14} class="mr-1" />
				{pair.loadingMore ? "Loading…" : "Load more"}
			</button>
		</div>
	</svelte:fragment>
	<svelte:fragment slot="summary" let:selected={message}>
		<span class="chip variant-soft-surface text-xs">{message.Framing}</span>
		<span class="whitespace-nowrap">{messageTime(message.CreatedAt)}</span>
		<span class="opacity-60">{message.Direction}</span>
	</svelte:fragment>
	<svelte:fragment slot="actions">
		<button
			class="btn btn-sm {primaryVariant($modeCurrent)}"
			disabled={!selected || view === "metadata"}
			aria-pressed={view === "raw"}
			on:click={toggleRaw}
		>
			<Binary size={14} class="mr-1" />
			{view === "raw" ? "Text form" : "Raw"}
		</button>
		<button class="btn btn-sm {primaryVariant($modeCurrent)}" disabled={!selected} on:click={copyToInject}>
			<Send size={14} class="mr-1" />
			Copy to Inject
		</button>
		<button class="btn btn-sm {primaryVariant($modeCurrent)}" disabled={!selected} on:click={toggleMetadata}>
			<Braces size={14} class="mr-1" />
			{view === "metadata" ? "View Message" : "Metadata"}
		</button>
	</svelte:fragment>
	<svelte:fragment slot="properties">
		{#if shown?.note}
			<div class="shrink-0 border-b border-surface-500/30 px-3 py-1 text-xs opacity-70">{shown.note}</div>
		{/if}
	</svelte:fragment>
</MessagesTable>

<script>
	// The Messages modal's shared message table and detail pane: the list
	// (#, direction arrow, then the kind's columns), keyboard selection,
	// follow-the-bottom scrolling, and the selected message in a read-only
	// editor under the kind's detail bar, prettified and wrapped by the
	// toggles of the side it went (paneToggles.js). On a narrow phone screen the list
	// and the detail are pane tabs (PaneTabs); tapping a message opens it.
	// The kind supplies its columns and formatting through props and slots.
	// Rows are keyed MessageRow components, so a live message adds a row
	// rather than redrawing the list.
	import { onDestroy, tick } from "svelte";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { primaryVariant } from "../launchpad/format.js";
	import { ArrowDown } from "lucide-svelte";
	import { paneWrap, prettify } from "../../stores";
	import PaneToggles from "../components/PaneToggles.svelte";
	import ShownText from "../prettify/ShownText.svelte";
	import { createShownText } from "../prettify/shownText.js";
	import { languageOf } from "./protobufText.js";
	import { sortMessages, toggleSort } from "./messageSort.js";
	import MessageRow from "./MessageRow.svelte";
	import PaneTabs from "../components/PaneTabs.svelte";

	/** The messages, in the order the kind keeps them. */
	export let messages = [];
	/** Changes when the table shows another source, to scroll to its end. */
	export let sourceKey;
	export let loading = false;
	export let error = "";
	/** Optional action shown beside `error` so a failed read can retry from anywhere in the list. */
	export let onRetry = null;
	/** The message's direction value; sorting the Dir column sorts by it. */
	export let directionOf = (message) => message.Direction;
	/** Whether a message goes the request (client) way: an up arrow. */
	export let isOutgoing = () => true;
	/** The kind's columns after # and Dir: [{ id, header, cell(message), width? }].
	 * The last one truncates and is tinted for an injected message. */
	export let columns = [];
	export let rowClass = () => "";
	export let rowTitle = () => "";
	export let isInjected = () => false;
	/** What the editor shows of a message in the current view: { text, language?
	 * (languageOf), format? (a body format Prettify handles, null for none) }. */
	export let detail = () => ({ text: "" });
	/** The tab's menu context, for the toggles' tooltips. */
	export let context;
	/** The selected message (bindable). */
	export let selected = null;
	/** The kind's detail view name; detail reads it. */
	export let view = "";
	/** A row's number in the # column; by default its place in the list. */
	export let numberOf = (_message, index) => index + 1;
	/** Chips shown before the last column's text: [{ label, class, title? }]. */
	export let rowChips = () => [];
	/** The key the message editor's find panel remembers its query under (editorFindMemory.js). */
	export let findKey = undefined;
	/** Whether messages are left unloaded: the `gap` slot shows before the
	 * message `gapBefore` names (the first one past them), or after the
	 * list when it names none. */
	export let gap = false;
	/** Whether the messages left are older than all of `messages`: the slot is
	 * then above the list, rows landing there leave what the reader sees in
	 * place, and no message is selected until one is chosen or none are left. */
	export let gapFirst = false;
	/** What the list says when it has no messages. */
	export let emptyText = "No messages yet";
	export let gapBefore = null;

	const VIRTUAL_THRESHOLD = 120;
	const OVERSCAN = 20;

	let narrowPane = "list";
	let sorting = { id: "ID", desc: false };
	let wrapPaused = false;
	let tableScroller;
	let autoScroll = true;
	let scrollSource;
	let previousMessageCount = 0;
	let scrollTop = 0;
	let viewportHeight = 480;
	let rowHeight = 29;
	let scrollRaf = 0;
	let resizeObserver = null;
	let gapRow;
	let heldSource;
	let heldRows = [];
	let heldGap = false;
	let selectedHint = -1;

	function findRowIndex(list, id, hint = -1) {
		if (hint >= 0 && hint < list.length && list[hint].ID === id) return hint;
		for (let i = 0; i < list.length; i++) {
			if (list[i].ID === id) return i;
		}
		return -1;
	}

	function syncViewport() {
		if (!tableScroller) return;
		const h = tableScroller.clientHeight;
		if (h > 0) viewportHeight = h;
		const firstRow = tableScroller.querySelector("tbody tr:not([data-gap]):not([data-spacer])");
		const measured = firstRow?.getBoundingClientRect().height ?? 0;
		if (measured >= 20 && measured <= 80 && Math.abs(measured - rowHeight) >= 0.05) {
			rowHeight = measured;
		}
	}

	let observedScroller = null;
	$: if (tableScroller !== observedScroller) {
		resizeObserver?.disconnect();
		resizeObserver = null;
		observedScroller = tableScroller;
		if (tableScroller) {
			resizeObserver = new ResizeObserver(() => {
				syncViewport();
				// The error line takes height from the list.
				if (autoScroll) scrollToBottom();
			});
			resizeObserver.observe(tableScroller);
			syncViewport();
		}
	}

	onDestroy(() => {
		if (scrollRaf) cancelAnimationFrame(scrollRaf);
		resizeObserver?.disconnect();
		shown.destroy();
	});

	function select(message) {
		selected = message || null;
	}

	async function scrollToBottom() {
		if (scrollRaf) {
			cancelAnimationFrame(scrollRaf);
			scrollRaf = 0;
		}
		await tick();
		if (!tableScroller) return;
		tableScroller.scrollTop = tableScroller.scrollHeight;
		scrollTop = tableScroller.scrollTop;
	}

	function handleTableScroll() {
		if (!tableScroller || scrollRaf) return;
		scrollRaf = requestAnimationFrame(() => {
			scrollRaf = 0;
			if (!tableScroller) return;
			scrollTop = tableScroller.scrollTop;
			const h = tableScroller.clientHeight;
			if (h > 0) viewportHeight = h;
			const distanceFromBottom = tableScroller.scrollHeight - scrollTop - h;
			autoScroll = distanceFromBottom <= 8;
		});
	}

	export function jumpToBottom() {
		autoScroll = true;
		scrollToBottom();
	}

	async function selectAtIndex(list, index) {
		if (index < 0 || index >= list.length) return;
		select(list[index]);
		if (index === list.length - 1) {
			jumpToBottom();
			return;
		}

		autoScroll = false;
		if (virtualized && tableScroller && (index < visibleStart || index >= visibleEnd)) {
			const targetTop = Math.max(0, index * rowHeight - Math.floor(viewportHeight / 2));
			tableScroller.scrollTop = targetTop;
			scrollTop = targetTop;
		}
		await tick();
		tableScroller
			?.querySelector('[data-msg-selected="true"]')
			?.scrollIntoView({ block: "nearest" });
	}

	$: {
		const messageCount = messages.length;
		if (sourceKey !== scrollSource) {
			scrollSource = sourceKey;
			previousMessageCount = messageCount;
			autoScroll = true;
			scrollToBottom();
		} else if (messageCount > previousMessageCount && autoScroll) {
			previousMessageCount = messageCount;
			scrollToBottom();
		} else {
			previousMessageCount = messageCount;
		}
	}

	export function selectPrevious() {
		// With none selected, the newest.
		const index = selected ? findRowIndex(rows, selected.ID, selectedHint) : rows.length;
		if (index > 0) selectedHint = index - 1;
		selectAtIndex(rows, index - 1);
	}

	export function selectNext() {
		const index = selected ? findRowIndex(rows, selected.ID, selectedHint) : -1;
		if (index >= 0) {
			selectedHint = index + 1;
			selectAtIndex(rows, index + 1);
		}
	}

	// The header: # and Dir sort (by id, by direction); the kind's columns
	// don't.
	$: headers = [
		{ id: "ID", header: "#", width: "w-12", sortable: true },
		{ id: "Direction", header: "Dir", width: "w-10", sortable: true },
		...columns.map((column, i) => ({
			id: column.id,
			header: column.header,
			width: column.width || "",
			sortable: false,
			extra: i !== columns.length - 1,
		})),
	];

	$: rows = sortMessages(messages, sorting, directionOf);
	// Newest first, older messages land at the end.
	$: gapAbove = gap && gapFirst && !(sorting?.id === "ID" && sorting.desc);
	$: scrollTop = holdPlace(rows, gapAbove, sourceKey);
	$: virtualized = rows.length > VIRTUAL_THRESHOLD;
	$: visibleStart = virtualized ? Math.max(0, Math.floor(scrollTop / rowHeight) - OVERSCAN) : 0;
	$: visibleEnd = virtualized
		? Math.min(rows.length, Math.ceil((scrollTop + Math.max(viewportHeight, 480)) / rowHeight) + OVERSCAN)
		: rows.length;
	$: visibleRows = virtualized ? rows.slice(visibleStart, visibleEnd) : rows;
	$: topPad = virtualized ? visibleStart * rowHeight : 0;
	$: bottomPad = virtualized ? Math.max(0, (rows.length - visibleEnd) * rowHeight) : 0;

	// The list's scroll position once `next` is drawn: moved with the row at
	// its top when messages landed above it.
	function holdPlace(next, gapNow, source) {
		const before = heldRows;
		const hadGap = heldGap;
		const sameSource = source === heldSource;
		heldSource = source;
		heldRows = next;
		heldGap = gapNow;
		if (!sameSource) return 0;
		if (!(hadGap || gapNow) || !tableScroller || !before.length || next.length < before.length) return scrollTop;
		const delta = next.length - before.length;
		// Following the bottom needs no DOM read: keep the virtualized window at
		// the end and let scrollToBottom snap after tick().
		if (autoScroll) {
			return Math.max(0, scrollTop + delta * rowHeight);
		}
		const at = tableScroller.scrollTop;
		const gapHeight = hadGap ? (gapRow?.offsetHeight ?? 0) : 0;
		const top = Math.max(0, Math.min(before.length - 1, Math.floor(Math.max(0, at - gapHeight) / rowHeight)));
		const anchorId = before[top].ID;
		const nextIndex = findRowIndex(next, anchorId, top + delta);
		const moved = (nextIndex >= 0 ? nextIndex : top) - top;
		if (!moved && hadGap === gapNow) return scrollTop;
		const place = Math.max(0, at + moved * rowHeight - (hadGap && !gapNow ? gapHeight : 0));
		const scrollerTop = tableScroller.getBoundingClientRect().top;
		const anchorEl = tableScroller.querySelector(`tr[data-msg-id="${CSS.escape(anchorId)}"]`);
		const anchorRelTop = anchorEl ? anchorEl.getBoundingClientRect().top - scrollerTop : null;
		settlePlace(anchorId, anchorRelTop, place);
		return place;
	}

	async function settlePlace(anchorId, anchorRelTop, fallbackPlace) {
		if (scrollRaf) {
			cancelAnimationFrame(scrollRaf);
			scrollRaf = 0;
		}
		await tick();
		if (!tableScroller || autoScroll) return;
		if (anchorRelTop !== null) {
			const afterEl = tableScroller.querySelector(`tr[data-msg-id="${CSS.escape(anchorId)}"]`);
			if (afterEl) {
				const delta = afterEl.getBoundingClientRect().top - tableScroller.getBoundingClientRect().top - anchorRelTop;
				if (Math.abs(delta) > 0.5) tableScroller.scrollTop += delta;
				scrollTop = tableScroller.scrollTop;
				return;
			}
		}
		tableScroller.scrollTop = fallbackPlace;
		scrollTop = tableScroller.scrollTop;
	}

	const onSelect = (message) => {
		narrowPane = "detail";
		select(message);
	};

	$: {
		if (rows.length === 0) {
			selectedHint = -1;
			select(null);
		} else if (gap && gapFirst) {
			// The oldest message isn't known yet, and a selected search match
			// may be one still to land; keep an existing selection synced if its
			// row object was patched in place (e.g. full payload fetched).
			if (selected) {
				const idx = findRowIndex(rows, selected.ID, selectedHint);
				if (idx >= 0) {
					selectedHint = idx;
					if (rows[idx] !== selected) select(rows[idx]);
				}
			}
		} else if (!selected) {
			selectedHint = 0;
			select(rows[0]);
		} else {
			const idx = findRowIndex(rows, selected.ID, selectedHint);
			if (idx >= 0) {
				selectedHint = idx;
				if (rows[idx] !== selected) select(rows[idx]);
			} else {
				selectedHint = 0;
				select(rows[0]);
			}
		}
	}

	const shown = createShownText();
	$: side = selected && isOutgoing(selected) ? "request" : "response";
	$: detailShown = selected ? detail(selected, view) : null;
	// Strings, so a live message doesn't load the editor's language again.
	$: language = detailShown?.language ?? null;
	$: format = detailShown?.format ?? null;
	$: if (detailShown) shown.sync({ id: selected.ID, text: detailShown.text, on: $prettify[side], format });

	/** Whether the selected message has a Prettify button. */
	export const prettifyOffered = () => Boolean(selected && format);
	/** Turns Prettify over for the selected message's side, when its text can be prettified. */
	export function togglePrettify() {
		if (format) prettify.toggle(side);
	}
	/** Turns Wrap lines over for the selected message's side. */
	export function toggleWrap() {
		if (selected) paneWrap.toggle(side);
	}
</script>

<div class="flex h-full min-h-0 w-full min-w-0 flex-col">
	{#if error}
		<div class="mb-2 flex items-center gap-2 text-sm text-error-500" role="alert">
			<span>{error}</span>
			{#if onRetry}
				<button class="btn btn-sm {primaryVariant($modeCurrent)}" on:click={onRetry}>Retry</button>
			{/if}
		</div>
	{/if}

	{#if loading && messages.length === 0}
		<div class="p-4 text-xs opacity-60">Loading…</div>
	{:else}
		<PaneTabs
			tabs={[
				{ id: "list", label: "Messages" },
				{ id: "detail", label: "Message" },
			]}
			bind:active={narrowPane}
		/>
		<div class="msg-panes flex min-h-0 w-full min-w-0 flex-1">
			<!-- left: table -->
			<div
				class="no-select relative flex min-h-0 w-1/2 min-w-0 flex-col border-r border-surface-500/30 font-mono text-xs"
				class:pane-off={narrowPane !== "list"}
			>
				{#if $$slots.listBar}
					<!-- Wraps when its controls don't fit (the search keeps a minimum
					     width), and the list below takes what height is left. -->
					<div
						class="msg-bar flex min-h-10 shrink-0 flex-wrap items-center gap-1 border-b border-surface-500/30 bg-surface-100-800-token px-2 py-1 font-sans"
					>
						<slot name="listBar" />
					</div>
				{/if}
				<div
					bind:this={tableScroller}
					class="min-h-0 flex-1 overflow-y-auto overflow-x-hidden"
					on:scroll={handleTableScroll}
				>
					<table class="msg-table table table-hover table-compact w-full table-fixed">
						<thead class="sticky top-0 z-10 bg-surface-100-800-token">
							<tr class="h-10">
								{#each headers as header (header.id)}
									<th class="!py-2 {header.width}" class:msg-extra={header.extra}>
										<div
											class="inline-flex items-center gap-1 whitespace-nowrap outline-none focus:outline-none"
											class:cursor-pointer={header.sortable}
											class:select-none={header.sortable}
											on:click={() => header.sortable && (sorting = toggleSort(sorting, header.id))}
											on:keydown
											role="button"
											tabindex="-1"
										>
											<span>{header.header}</span>
											{#if sorting?.id === header.id}
												<span>{sorting.desc ? "↓" : "↑"}</span>
											{/if}
										</div>
									</th>
								{/each}
							</tr>
						</thead>
						<tbody>
							{#if gapAbove}
								<tr data-gap bind:this={gapRow}>
									<td colspan={headers.length} class="!p-0 font-sans"><slot name="gap" /></td>
								</tr>
							{/if}
							{#if topPad > 0}
								<tr data-spacer aria-hidden="true">
									<td colspan={headers.length} class="!border-0 !p-0" style="height: {topPad}px;"></td>
								</tr>
							{/if}
							{#each visibleRows as message, offset (message.ID)}
								{@const i = visibleStart + offset}
								{#if gap && message.ID === gapBefore}
									<tr data-gap>
										<td colspan={headers.length} class="p-0 font-sans"><slot name="gap" /></td>
									</tr>
								{/if}
								<MessageRow
									{message}
									number={numberOf(message, i)}
									selected={selected?.ID === message.ID}
									{columns}
									{rowClass}
									{rowTitle}
									{isInjected}
									{isOutgoing}
									{rowChips}
									{onSelect}
								/>
							{:else}
								<tr>
									<td colspan={headers.length} class="p-4 text-center opacity-60">
										{emptyText}
									</td>
								</tr>
							{/each}
							{#if bottomPad > 0}
								<tr data-spacer aria-hidden="true">
									<td colspan={headers.length} class="!border-0 !p-0" style="height: {bottomPad}px;"></td>
								</tr>
							{/if}
						</tbody>
					</table>
					{#if gap && !gapAbove && gapBefore == null}
						<div class="font-sans"><slot name="gap" /></div>
					{/if}
				</div>
				{#if !autoScroll && messages.length > 0}
					<!-- An opaque backing: the light theme's ghost button would let
					     the rows show through. -->
					<div class="absolute bottom-3 left-1/2 z-20 -translate-x-1/2 bg-surface-50-900-token shadow-lg">
						<button class="btn btn-sm {primaryVariant($modeCurrent)}" on:click={jumpToBottom}>
							<ArrowDown size={14} />
							Jump to bottom
						</button>
					</div>
				{/if}
			</div>

			<!-- right: header-aligned toolbar + editor aligned to first row -->
			<div class="flex min-h-0 w-1/2 min-w-0 flex-col" class:pane-off={narrowPane !== "detail"}>
				<div
					class="msg-bar flex h-10 shrink-0 items-center justify-between gap-2 border-b border-surface-500/30 bg-surface-100-800-token px-2 text-xs"
				>
					<div class="flex min-w-0 items-center gap-2 opacity-80">
						{#if selected}
							<slot name="summary" {selected} />
						{:else}
							<span class="opacity-60">No message selected</span>
						{/if}
						<slot name="status" />
					</div>
					<div class="flex shrink-0 items-center gap-1 self-stretch">
						{#if selected}<PaneToggles {side} {context} prettifiable={format !== null} {wrapPaused} />{/if}
						<slot name="actions" {selected} />
					</div>
				</div>

				{#if selected}
					<slot name="properties" {selected} />
				{/if}

				<div class="flex min-h-0 flex-1 flex-col pt-[3px]">
					{#if selected}
						<ShownText
							{findKey}
							lang={languageOf(language)}
							shown={$shown}
							onAnyway={shown.prettifyAnyway}
							wrap={$paneWrap[side]}
							on:suspend={(event) => (wrapPaused = event.detail)}
						/>
					{/if}
				</div>
			</div>
		</div>
	{/if}
</div>

<style>
	/* Dense table rows (docs/agents/maps/ui.md, Type scale), as the Ledger's:
	   Skeleton's .table sets its cells to 0.875rem with 1rem padding, and
	   .table-compact only trims that padding to 0.75rem. */
	.msg-table :global(thead th),
	.msg-table :global(tbody td) {
		font-size: 0.6875rem;
		line-height: 1rem;
	}
	.msg-table :global(tbody tr:not([data-gap]) td) {
		padding-top: 0.375rem !important;
		padding-bottom: 0.375rem !important;
	}

	/* The mobile layout (html.mobile, lib/platform.js). The selectors are
	   global, as app.css's shared mobile rules are, so they weigh the same
	   against Skeleton's and Tailwind's classes. */
	@media (max-width: 40rem) {
		/* The list keeps #, Dir and the kind's last column (the preview),
		   so the preview is readable; the detail shows the message's time.
		   The others collapse to no width rather than leave the table, so the
		   gap row's colspan still matches its columns. */
		:global(html.mobile .msg-table .msg-extra) {
			width: 0;
			padding: 0 !important;
			visibility: hidden;
		}
		/* Skeleton's .table hides its overflow, which pins the sticky header
		   to the table instead of the scroller. */
		:global(html.mobile .msg-table) {
			overflow: visible;
		}
		:global(html.mobile .msg-panes > div) {
			width: 100%;
			border-right-width: 0;
		}
	}
</style>

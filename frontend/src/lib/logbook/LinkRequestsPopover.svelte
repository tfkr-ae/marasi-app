<script>
	// The Link requests popover, anchored below the Evidence tab bar so
	// opening, searching, linking and closing never shift the record layout.
	// Stages additions and removals on the store's `requestsFix` slot:
	// nothing is written until Save (⌘↵); Cancel, Esc or a click outside
	// (while clean) drops it.
	import { createEventDispatcher, onDestroy, onMount, tick } from "svelte";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { Save, Search, Undo2, X } from "lucide-svelte";
	import { changesOf, isDirty } from "../../stores/logbookStore.js";
	import { ledgerStore } from "../../stores/ledgerStore.js";
	import { NO_BODIES } from "../../stores/trafficApi.js";
	import { createRequestPicker } from "../requestPicker.js";
	import { mobile, phoneWidth } from "../platform.js";
	import { METHOD_CLASS, neutralVariant, primaryVariant, statusClass } from "../launchpad/format.js";

	export let store;
	export let fix;
	/** Bodyless pair reader (shared with EvidenceViewer's cache when available). */
	export let readRow = null;

	const dispatch = createEventDispatcher();
	let box;
	let searchInput;

	$: primary = primaryVariant($modeCurrent);
	$: neutral = neutralVariant($modeCurrent);
	$: draft = fix.draft;
	$: original = fix.original;
	$: changes = changesOf(fix);
	$: dirty = isDirty(fix);
	$: kept = (id) => draft.Requests.includes(id);
	$: requestIds = [...draft.Requests, ...original.Requests.filter((id) => !draft.Requests.includes(id))];

	// Focus the search field on desktop when opened by click or shortcut,
	// without jumping scroll. On a phone, keep the software keyboard down
	// until the researcher taps the search box.
	let focusedSeq = null;
	$: if (box && fix.focus && !$mobile && fix.seq !== focusedSeq) {
		focusedSeq = fix.seq;
		tick().then(() => searchInput?.focus({ preventScroll: true }));
	}

	// On a phone, bound the popover above the visual viewport's bottom so
	// the software keyboard (and iOS's floating input accessory toolbar)
	// never covers the Cancel/Save footer.
	let viewportMaxPx = null;
	function fitViewport() {
		if (!$phoneWidth || !box || typeof window === "undefined" || !window.visualViewport) {
			viewportMaxPx = null;
			return;
		}
		const vv = window.visualViewport;
		const top = box.getBoundingClientRect().top;
		const keyboardUp = vv.height < window.innerHeight - 100;
		const pad = keyboardUp ? 64 : 8;
		const avail = Math.floor(vv.height + vv.offsetTop - top - pad);
		viewportMaxPx = avail > 0 ? Math.max(140, avail) : null;
	}
	onMount(() => {
		const vv = typeof window !== "undefined" ? window.visualViewport : null;
		if (!vv) return;
		fitViewport();
		vv.addEventListener("resize", fitViewport);
		vv.addEventListener("scroll", fitViewport);
		return () => {
			vv.removeEventListener("resize", fitViewport);
			vv.removeEventListener("scroll", fitViewport);
		};
	});
	$: if ($phoneWidth && box) tick().then(fitViewport);

	const save = () => dirty && !fix.saving && dispatch("save");

	function onKeydown(event) {
		if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
			event.preventDefault();
			save();
		} else if (event.key === "Escape") {
			event.preventDefault();
			event.stopPropagation();
			store.closeRequestsFix();
		}
	}

	function onWindowPointerDown(event) {
		if (dirty || fix.saving || !box) return;
		const target = event.target;
		if (box.contains(target)) return;
		if (target?.closest?.(".logbook-evidence-link")) return;
		store.cancelRequestsFix();
	}

	// Traffic search for linking requests.
	const picker = createRequestPicker(ledgerStore.searchRequests);
	const pickerError = picker.error;
	let q = "";
	$: picker.search(q);
	$: hits = $picker.filter((option) => !draft.Requests.includes(option.value)).slice(0, 12);
	onDestroy(() => picker.cancel());

	const rowFromPair = (details) => ({
		number: details.Request?.Number ?? null,
		method: details.Request?.Method ?? "",
		url: `${details.Request?.Host ?? ""}${details.Request?.Path ?? ""}`,
		status: details.Response?.StatusCode ?? 0,
	});
	const rowFromOption = (option) => ({
		number: option.Number ?? null,
		method: option.Method ?? "",
		url: `${option.Host ?? ""}${option.Path ?? ""}`,
		status: option.StatusCode ?? 0,
	});

	let labels = {};
	$: requestIds.forEach(loadLabel);
	async function loadLabel(id) {
		if (labels[id]) return;
		labels[id] = { number: null, method: "", url: "…", status: 0 };
		const reader = readRow ?? ((pairId) => store.readPair(pairId, NO_BODIES));
		const pair = await reader(id).catch(() => null);
		labels = {
			...labels,
			[id]: pair ? rowFromPair(pair) : { number: null, method: "", url: "Couldn't read this request", status: 0 },
		};
	}

	function link(option) {
		labels = { ...labels, [option.value]: rowFromOption(option) };
		store.linkFixRequest(option.value);
		q = "";
		if (!$mobile) tick().then(() => searchInput?.focus({ preventScroll: true }));
	}

	function onSearchKey(event) {
		if (event.key === "Enter" && !(event.metaKey || event.ctrlKey) && hits[0]) {
			event.preventDefault();
			link(hits[0]);
		}
	}
</script>

<svelte:window on:pointerdown={onWindowPointerDown} />

<!-- svelte-ignore a11y-no-noninteractive-element-interactions -->
<div
	bind:this={box}
	class="logbook-evidence-fix logbook-fix absolute top-1.5 z-30 flex max-h-[calc(100%-0.75rem)] flex-col border border-surface-500/30 bg-surface-50 text-xs shadow-xl dark:bg-surface-800 {$phoneWidth
		? 'inset-x-2'
		: 'right-2 w-[28rem] max-w-[calc(100%-1rem)]'}"
	style={viewportMaxPx != null ? `max-height: min(calc(100% - 0.75rem), ${viewportMaxPx}px)` : ""}
	role="dialog"
	aria-label="Link requests"
	data-fix="Requests"
	data-no-swipe
	on:keydown={onKeydown}
>
	<div class="flex-none border-b border-surface-500/20 p-2.5">
		<div class="flex h-8 items-center gap-2 bg-surface-200-700-token px-2 focus-within:ring-1 focus-within:ring-primary-500/60">
			<Search size={12} class="flex-none opacity-60" />
			<input
				bind:this={searchInput}
				class="h-6 min-w-0 flex-1 border-0 bg-transparent p-0 text-xs placeholder:opacity-60 focus:ring-0"
				placeholder="Search traffic to link (#12, host or path)"
				data-fix-search
				bind:value={q}
				on:keydown={onSearchKey}
			/>
			{#if q}
				<button
					type="button"
					class="flex-none p-0.5 opacity-60 hover:opacity-100"
					title="Clear search"
					aria-label="Clear search"
					on:click={() => {
						q = "";
						searchInput?.focus({ preventScroll: true });
					}}><X size={12} /></button
				>
			{/if}
		</div>
	</div>

	<div class="min-h-0 flex-1 space-y-2 overflow-auto p-2.5">
		{#if q.trim()}
			<div class="border border-surface-500/20 bg-surface-100/60 py-1 dark:bg-surface-900/50" data-fix-matches>
				{#each hits as option (option.value)}
					{@const row = rowFromOption(option)}
					{#if $phoneWidth}
						<button
							type="button"
							class="block w-full border-b border-surface-500/15 px-2 py-1.5 text-left font-mono text-2xs last:border-b-0 hover:bg-primary-500/15"
							on:mousedown|preventDefault
							on:click={() => link(option)}
						>
							<span class="flex items-baseline gap-2">
								<span class="opacity-60">{row.number != null ? `#${row.number}` : ""}</span>
								<span class="font-bold {METHOD_CLASS[row.method] ?? ''}">{row.method}</span>
								<span class="ml-auto {statusClass(row.status)}">{row.status || ""}</span>
							</span>
							<span class="mt-0.5 block truncate opacity-80" title={row.url}>{row.url}</span>
						</button>
					{:else}
						<button
							type="button"
							class="flex w-full items-center gap-2 px-2 py-1 text-left font-mono text-2xs hover:bg-primary-500/15"
							on:mousedown|preventDefault
							on:click={() => link(option)}
						>
							<span class="w-10 flex-none opacity-60">{row.number != null ? `#${row.number}` : ""}</span>
							<span class="w-12 flex-none {METHOD_CLASS[row.method] ?? ''}">{row.method}</span>
							<span class="min-w-0 flex-1 truncate" title={row.url}>{row.url}</span>
							<span class="w-8 flex-none text-right {statusClass(row.status)}">{row.status || ""}</span>
						</button>
					{/if}
				{:else}
					{#if $pickerError}
						<p role="alert" class="px-2 py-1.5 text-2xs text-error-600 dark:text-error-400">Couldn't search traffic</p>
					{:else}
						<p class="px-2 py-1.5 text-2xs opacity-60">No matching traffic</p>
					{/if}
				{/each}
			</div>
		{/if}

		{#if requestIds.length}
			<div class="space-y-1">
				<div class="text-3xs font-bold uppercase tracking-wider opacity-50">Linked ({draft.Requests.length})</div>
				{#each requestIds as id (id)}
					{@const row = labels[id] ?? {}}
					{@const gone = !kept(id)}
					{#if $phoneWidth}
						<div class="flex items-center gap-2 border-b border-surface-500/15 py-1.5 font-mono text-2xs last:border-b-0" data-fix-request={gone ? undefined : id}>
							<div class="min-w-0 flex-1">
								<div class="flex items-baseline gap-2">
									<span class={gone ? "opacity-40" : "opacity-60"}>{row.number != null ? `#${row.number}` : ""}</span>
									<span class="font-bold {gone ? 'opacity-40' : (METHOD_CLASS[row.method] ?? '')}">{row.method}</span>
									{#if !gone && !original.Requests.includes(id)}
										<span class="badge flex-none bg-primary-500/20 px-1 py-0 font-sans text-3xs">new</span>
									{/if}
									<span class="ml-auto {gone ? 'opacity-40' : statusClass(row.status)}">{row.status || ""}</span>
								</div>
								<div class="mt-0.5 truncate {gone ? 'line-through opacity-40' : 'opacity-80'}" title={row.url}>{row.url}</div>
							</div>
							{#if gone}
								<button
									type="button"
									class="flex-none p-1 opacity-70 hover:opacity-100"
									title="Undo unlink"
									aria-label="Undo unlink"
									on:click={() => store.linkFixRequest(id)}><Undo2 size={14} /></button
								>
							{:else}
								<button
									type="button"
									class="flex-none p-1 opacity-70 hover:opacity-100"
									title="Unlink"
									aria-label="Unlink"
									on:click={() => store.unlinkFixRequest(id)}><X size={14} /></button
								>
							{/if}
						</div>
					{:else}
						<div class="flex items-center gap-2 py-0.5 font-mono text-2xs" data-fix-request={gone ? undefined : id}>
							<span class="w-10 flex-none {gone ? 'opacity-40' : 'opacity-60'}">{row.number != null ? `#${row.number}` : ""}</span>
							<span class="w-12 flex-none {gone ? 'opacity-40' : (METHOD_CLASS[row.method] ?? '')}">{row.method}</span>
							<span class="min-w-0 flex-1 truncate {gone ? 'line-through opacity-40' : ''}" title={row.url}>{row.url}</span>
							{#if !gone && !original.Requests.includes(id)}
								<span class="badge flex-none bg-primary-500/20 px-1 py-0 font-sans text-3xs">new</span>
							{/if}
							<span class="w-8 flex-none text-right {gone ? 'opacity-40' : statusClass(row.status)}">{row.status || ""}</span>
							{#if gone}
								<button
									type="button"
									class="flex-none p-0.5 opacity-70 hover:opacity-100"
									title="Undo unlink"
									aria-label="Undo unlink"
									on:click={() => store.linkFixRequest(id)}><Undo2 size={12} /></button
								>
							{:else}
								<button
									type="button"
									class="flex-none p-0.5 opacity-70 hover:opacity-100"
									title="Unlink"
									aria-label="Unlink"
									on:click={() => store.unlinkFixRequest(id)}><X size={12} /></button
								>
							{/if}
						</div>
					{/if}
				{/each}
			</div>
		{:else if !q.trim()}
			<p class="py-2 text-center text-2xs opacity-60">Search above to link requests</p>
		{/if}
	</div>

	<div class="flex flex-none items-center gap-2 border-t border-surface-500/20 px-2.5 py-2">
		<span class="min-w-0 flex-1 truncate text-2xs">
			{#if fix.error}
				<span class="text-error-500" title={String(fix.error)}>Not saved: {String(fix.error)}</span>
			{:else if fix.remote === "changed"}
				<span class="text-warning-800 dark:text-warning-500" data-remote-notice>Changed elsewhere. Save keeps yours.</span>
			{:else if dirty}
				<span class="opacity-70">{changes.join(", ")}</span>
			{/if}
		</span>
		<button type="button" class="btn btn-sm flex-none {neutral}" data-fix-cancel disabled={fix.saving} on:click={() => store.cancelRequestsFix()}
			>Cancel</button
		>
		<button type="button" class="btn btn-sm flex-none {primary}" data-fix-save disabled={!dirty || fix.saving} title="Save (⌘↵)" on:click={save}>
			<Save size={13} class="mr-1" />{fix.saving ? "Saving…" : "Save"}
		</button>
	</div>
</div>

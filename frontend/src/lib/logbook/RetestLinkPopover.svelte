<script>
	// Floating request-picker popover for linking/unlinking pairs on a specific
	// finding retest, mirroring LinkRequestsPopover.svelte's search, staging,
	// phone viewport fitting, and keyboard ergonomics without touching the
	// finding's main `requestsFix` slot.
	import { onDestroy, onMount, tick } from "svelte";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { Save, Search, Undo2, X } from "lucide-svelte";
	import { ledgerStore } from "../../stores/ledgerStore.js";
	import { sameID } from "../ledger/pairs.js";
	import { METHOD_CLASS, neutralVariant, primaryVariant, statusClass } from "../launchpad/format.js";
	import { mobile, phoneWidth } from "../platform.js";
	import { createRequestPicker } from "../requestPicker.js";
	import { createRetryableRowMap } from "../reconnectRead.js";
	import { service } from "../service/index.js";
	import { serviceErrorMessage } from "../service/errors.js";
	import { retestRequestsDiff } from "./retestForm.js";

	export let store;
	export let findingId;
	export let retest;
	/** Bodyless pair reader (shared with RetestRequests's cache). */
	export let readRow;
	export let onClose = () => {};

	let box;
	let searchInput;
	let keepBtn;
	let draftIds = [...(retest?.Requests ?? [])];
	let saving = false;
	let error = null;
	let confirmingDiscard = false;

	$: primary = primaryVariant($modeCurrent);
	$: neutral = neutralVariant($modeCurrent);
	$: originalIds = retest?.Requests ?? [];
	$: diff = retestRequestsDiff(originalIds, draftIds);
	$: dirty = diff.dirty;
	$: if (!dirty) confirmingDiscard = false;
	$: errorText = error ? serviceErrorMessage(error, "Couldn't save links") : "";
	// Keep clean drafts in sync if another client changes this retest's links.
	let prevOriginalIds = [...(retest?.Requests ?? [])];
	let lastOriginalKey = prevOriginalIds.map(String).join(",");
	function syncRemote(nextIds) {
		const nextKey = nextIds.map(String).join(",");
		if (nextKey === lastOriginalKey) return;
		const wasClean = !retestRequestsDiff(prevOriginalIds, draftIds).dirty;
		prevOriginalIds = [...nextIds];
		lastOriginalKey = nextKey;
		if (wasClean && !saving) draftIds = [...nextIds];
	}
	$: syncRemote(originalIds);

	/**
	 * Closes immediately when clean and not saving; when dirty, opens an inline
	 * discard confirmation so Escape never silently drops staged links.
	 */
	export function requestClose() {
		if (saving) return;
		if (!dirty) {
			onClose();
			return;
		}
		if (confirmingDiscard) {
			confirmingDiscard = false;
			if (!$mobile) tick().then(() => searchInput?.focus({ preventScroll: true }));
			return;
		}
		confirmingDiscard = true;
		tick().then(() => keepBtn?.focus());
	}

	const hasId = (list, id) => list.some((x) => sameID(x, id));
	$: kept = (id) => hasId(draftIds, id);
	$: requestIds = [...draftIds, ...originalIds.filter((id) => !hasId(draftIds, id))];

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
		if (!$mobile) tick().then(() => searchInput?.focus({ preventScroll: true }));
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

	async function save() {
		if (!dirty || saving) return;
		saving = true;
		confirmingDiscard = false;
		error = null;
		const result = await store.saveRetestRequests(findingId, retest.ID, draftIds);
		saving = false;
		if (result.ok) {
			onClose();
		} else if (result.error) {
			error = result.error;
		}
	}

	function onKeydown(event) {
		if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
			event.preventDefault();
			event.stopPropagation();
			save();
		}
	}

	function onWindowPointerDown(event) {
		if (dirty || saving || !box) return;
		const target = event.target;
		if (box.contains(target)) return;
		if (target?.closest?.(`[data-retest-link="${retest.ID}"]`)) return;
		onClose();
	}

	const picker = createRequestPicker(ledgerStore.searchRequests);
	const pickerError = picker.error;
	let q = "";
	$: picker.search(q);
	$: hits = $picker.filter((option) => !hasId(draftIds, option.value)).slice(0, 12);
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

	const labelMap = createRetryableRowMap({
		read: async (id) => {
			const pair = await readRow(id);
			return pair ? rowFromPair(pair) : null;
		},
		onReconnect: (fn) => service.on("stream.open", fn),
		onError: (err) => console.error("Reading the retest request failed:", err),
	});
	onDestroy(labelMap.destroy);
	$: labelMap.sync(requestIds);
	const displayLabel = (entry) => {
		if (!entry || entry.status === "loading") return { number: null, method: "", url: "…", status: 0 };
		if (entry.status === "missing") return { number: null, method: "", url: "Request not found", status: 0 };
		if (entry.status === "failed") return { number: null, method: "", url: "Couldn't read this request", status: 0 };
		return entry.value;
	};

	function stageLink(id) {
		if (!hasId(draftIds, id)) draftIds = [...draftIds, id];
	}

	function stageUnlink(id) {
		draftIds = draftIds.filter((x) => !sameID(x, id));
	}

	function linkOption(option) {
		labelMap.seed(option.value, rowFromOption(option));
		stageLink(option.value);
		q = "";
		if (!$mobile) tick().then(() => searchInput?.focus({ preventScroll: true }));
	}

	function onSearchKey(event) {
		if (event.key === "Enter" && !(event.metaKey || event.ctrlKey) && hits[0]) {
			event.preventDefault();
			linkOption(hits[0]);
		}
	}

	const quietIcon =
		"text-dim-70 hover:text-surface-900 focus-visible:text-surface-900 dark:hover:text-surface-50 dark:focus-visible:text-surface-50";
</script>

<svelte:window on:pointerdown={onWindowPointerDown} />

<!-- svelte-ignore a11y-no-noninteractive-element-interactions -->
<div
	bind:this={box}
	class="logbook-retest-link-popover absolute top-1.5 z-30 flex max-h-[22rem] flex-col border border-surface-500/30 bg-surface-50 text-xs shadow-xl dark:bg-surface-800 {$phoneWidth
		? 'inset-x-2'
		: 'right-2 w-[28rem] max-w-[calc(100%-1rem)]'}"
	style={viewportMaxPx != null ? `max-height: min(22rem, ${viewportMaxPx}px)` : ""}
	role="dialog"
	aria-label="Link retest requests"
	data-retest-link-popover={retest.ID}
	data-no-swipe
	on:keydown={onKeydown}
>
	<div class="flex-none border-b border-surface-500/20 p-2.5">
		<div class="field-box flex h-8 items-center gap-2 bg-surface-200-700-token px-2 focus-within:ring-1 focus-within:ring-primary-500/60">
			<Search size={12} class="flex-none text-dim-60" aria-hidden="true" />
			<input
				bind:this={searchInput}
				name="retest_traffic_search"
				autocomplete="off"
				spellcheck="false"
				aria-label="Search traffic to link"
				class="h-6 min-w-0 flex-1 border-0 bg-transparent p-0 text-xs focus:ring-0"
				placeholder="Search traffic to link (#12, host or path)"
				data-retest-link-search
				bind:value={q}
				on:keydown={onSearchKey}
			/>
			{#if q}
				<button
					type="button"
					class="flex-none p-0.5 {quietIcon}"
					title="Clear search"
					aria-label="Clear search"
					on:click={() => {
						q = "";
						searchInput?.focus({ preventScroll: true });
					}}><X size={12} aria-hidden="true" /></button
				>
			{/if}
		</div>
	</div>

	<div class="min-h-0 flex-1 space-y-2 overflow-auto overscroll-contain p-2.5">
		{#if q.trim()}
			<div class="border border-surface-500/20 bg-surface-100/60 py-1 dark:bg-surface-900/50" data-retest-link-matches>
				{#each hits as option (option.value)}
					{@const row = rowFromOption(option)}
					{#if $phoneWidth}
						<button
							type="button"
							class="block w-full border-b border-surface-500/15 px-2 py-1.5 text-left font-mono text-2xs last:border-b-0 hover:bg-primary-500/15"
							on:mousedown|preventDefault
							on:click={() => linkOption(option)}
						>
							<span class="flex items-baseline gap-2">
								<span class="tabular-nums text-dim-60">{row.number != null ? `#${row.number}` : ""}</span>
								<span class="font-bold {METHOD_CLASS[row.method] ?? ''}">{row.method}</span>
								<span class="ml-auto tabular-nums {statusClass(row.status)}">{row.status || ""}</span>
							</span>
							<span class="mt-0.5 block truncate text-dim-80" title={row.url}>{row.url}</span>
						</button>
					{:else}
						<button
							type="button"
							class="flex w-full items-center gap-2 px-2 py-1 text-left font-mono text-2xs hover:bg-primary-500/15"
							on:mousedown|preventDefault
							on:click={() => linkOption(option)}
						>
							<span class="w-10 flex-none tabular-nums text-dim-60">{row.number != null ? `#${row.number}` : ""}</span>
							<span class="w-12 flex-none {METHOD_CLASS[row.method] ?? ''}">{row.method}</span>
							<span class="min-w-0 flex-1 truncate" title={row.url}>{row.url}</span>
							<span class="w-8 flex-none text-right tabular-nums {statusClass(row.status)}">{row.status || ""}</span>
						</button>
					{/if}
				{:else}
					{#if $pickerError}
						<p role="alert" class="px-2 py-1.5 text-2xs text-error-600 dark:text-error-400">Couldn't search traffic</p>
					{:else}
						<p class="px-2 py-1.5 text-2xs text-dim-60">No matching traffic</p>
					{/if}
				{/each}
			</div>
		{/if}

		{#if requestIds.length}
			<div class="space-y-1">
				<div class="text-3xs font-bold uppercase tracking-wider tabular-nums text-dim-50">Linked ({draftIds.length})</div>
				{#each requestIds as id (id)}
					{@const row = displayLabel($labelMap[id])}
					{@const gone = !kept(id)}
					{@const verb = gone ? "Undo unlink" : "Unlink"}
					{#if $phoneWidth}
						<div class="flex items-center gap-2 border-b border-surface-500/15 py-1.5 font-mono text-2xs last:border-b-0" data-retest-staged-request={gone ? undefined : id}>
							<div class="min-w-0 flex-1">
								<div class="flex items-baseline gap-2">
									<span class="tabular-nums {gone ? 'text-dim-40' : 'text-dim-60'}">{row.number != null ? `#${row.number}` : ""}</span>
									<span class="font-bold {gone ? 'text-dim-40' : (METHOD_CLASS[row.method] ?? '')}">{row.method}</span>
									{#if !gone && !hasId(originalIds, id)}
										<span class="badge flex-none bg-primary-500/20 px-1 py-0 font-sans text-3xs">new</span>
									{/if}
									<span class="ml-auto tabular-nums {gone ? 'text-dim-40' : statusClass(row.status)}">{row.status || ""}</span>
								</div>
								<div class="mt-0.5 truncate {gone ? 'line-through text-dim-40' : 'text-dim-80'}" title={row.url}>{row.url}</div>
							</div>
							<button
								type="button"
								class="flex-none p-1 {quietIcon}"
								title={verb}
								aria-label={verb}
								on:click={() => (gone ? stageLink(id) : stageUnlink(id))}
							>
								{#if gone}<Undo2 size={14} aria-hidden="true" />{:else}<X size={14} aria-hidden="true" />{/if}
							</button>
						</div>
					{:else}
						<div class="flex items-center gap-2 py-0.5 font-mono text-2xs" data-retest-staged-request={gone ? undefined : id}>
							<span class="w-10 flex-none tabular-nums {gone ? 'text-dim-40' : 'text-dim-60'}">{row.number != null ? `#${row.number}` : ""}</span>
							<span class="w-12 flex-none {gone ? 'text-dim-40' : (METHOD_CLASS[row.method] ?? '')}">{row.method}</span>
							<span class="min-w-0 flex-1 truncate {gone ? 'line-through text-dim-40' : ''}" title={row.url}>{row.url}</span>
							{#if !gone && !hasId(originalIds, id)}
								<span class="badge flex-none bg-primary-500/20 px-1 py-0 font-sans text-3xs">new</span>
							{/if}
							<span class="w-8 flex-none text-right tabular-nums {gone ? 'text-dim-40' : statusClass(row.status)}">{row.status || ""}</span>
							<button
								type="button"
								class="flex-none p-0.5 {quietIcon}"
								title={verb}
								aria-label={verb}
								on:click={() => (gone ? stageLink(id) : stageUnlink(id))}
							>
								{#if gone}<Undo2 size={12} aria-hidden="true" />{:else}<X size={12} aria-hidden="true" />{/if}
							</button>
						</div>
					{/if}
				{/each}
			</div>
		{:else if !q.trim()}
			<p class="py-2 text-center text-2xs text-dim-60">Search above to link requests</p>
		{/if}
	</div>

	<div class="flex flex-none flex-wrap items-center gap-2 border-t border-surface-500/20 px-2.5 py-2">
		{#if confirmingDiscard}
			<span class="min-w-0 flex-1 break-words text-2xs font-medium text-warning-800 dark:text-warning-400" role="alert" data-retest-link-discard-prompt>
				Discard unsaved links?
			</span>
			<button
				bind:this={keepBtn}
				type="button"
				class="btn btn-sm flex-none {neutral}"
				data-retest-link-keep
				disabled={saving}
				on:click={() => {
					confirmingDiscard = false;
					if (!$mobile) tick().then(() => searchInput?.focus({ preventScroll: true }));
				}}>Keep</button
			>
			<button type="button" class="btn btn-sm flex-none {primary}" data-retest-link-discard disabled={saving} on:click={onClose}>Discard</button>
		{:else}
			<span class="min-w-0 flex-1 break-words text-2xs">
				{#if errorText}
					<span class="text-error-500" role="alert">Not saved: {errorText}</span>
				{:else if dirty}
					<span class="text-dim-70">{diff.summary.join(", ")}</span>
				{/if}
			</span>
			<button type="button" class="btn btn-sm flex-none {neutral}" data-retest-link-cancel disabled={saving} on:click={onClose}>Cancel</button>
			<button type="button" class="btn btn-sm flex-none {primary}" data-retest-link-save disabled={!dirty || saving} title="Save (⌘↵)" on:click={save}>
				<Save size={13} class="mr-1" aria-hidden="true" />{saving ? "Saving…" : "Save"}
			</button>
		{/if}
	</div>
</div>

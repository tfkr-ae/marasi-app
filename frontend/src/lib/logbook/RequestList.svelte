<script>
	// A record's linked requests as rows to pick from: number, method, host
	// and path, and status, read with `read` as each row shows. `roomy` rows
	// (a phone's list) put the host and path on a line of their own;
	// `compact` rows (the record view's folded list) show only the number and
	// status, with the rest in a tooltip.
	import { createEventDispatcher, tick } from "svelte";
	import { METHOD_CLASS, statusClass } from "../launchpad/format.js";
	import { requestTip } from "./evidenceFold.js";

	/** The linked requests' IDs. */
	export let ids = [];
	/** Reads a row, id -> Promise of a pair, or of its listed part (pairRows.js). */
	export let read;
	/** The picked request's ID. */
	export let selected = null;
	/** Two-line rows, for a phone. */
	export let roomy = false;
	/** Number and status only, for the folded list. */
	export let compact = false;

	/** `pick`: a row was tapped. */
	const dispatch = createEventDispatcher();
	function pick(id) {
		selected = id;
		if (rows[id]?.failed) load(id);
		dispatch("pick", id);
	}

	// Each row's pair once read: undefined while it loads, null if it is gone,
	// or { failed: true } on a transient read error.
	// Coalesce concurrent resolutions in a microtask so loading N linked
	// requests does not trigger N full object spreads and re-renders.
	let rows = {};
	let pendingRows = null;
	$: for (const id of ids) if (!(id in rows)) load(id);
	async function load(id) {
		rows[id] = undefined;
		let row;
		try {
			row = await read(id);
		} catch {
			row = { failed: true };
		}
		if (!pendingRows) {
			pendingRows = {};
			queueMicrotask(() => {
				const patch = pendingRows;
				pendingRows = null;
				if (patch) rows = { ...rows, ...patch };
			});
		}
		pendingRows[id] = row;
	}

	// A request picked by key (Next or Previous Linked Request) scrolls into view.
	let list;
	$: reveal(selected);
	async function reveal() {
		await tick();
		list?.querySelector('[aria-current="true"]')?.scrollIntoView?.({ block: "nearest" });
	}
</script>

<div class="logbook-requests min-h-0 overflow-auto" bind:this={list}>
	{#each ids as id (id)}
		{@const pair = rows[id]}
		{@const on = String(selected) === String(id)}
		{#if compact}
			<button
				type="button"
				class="relative flex h-8 w-full flex-col items-center justify-center font-mono text-3xs leading-tight {on
					? 'bg-primary-500/20'
					: 'hover:bg-surface-200/70 dark:hover:bg-surface-700/60'}"
				aria-current={on ? "true" : undefined}
				title={pair && !pair.failed
					? requestTip(pair)
					: pair?.failed
						? "Couldn't read this request"
						: pair === null
							? "Request not found"
							: undefined}
				on:click={() => pick(id)}
			>
				{#if on}<span class="absolute bottom-0 left-0 top-0 w-[3px] bg-primary-500"></span>{/if}
				{#if pair && !pair.failed}
					<span class="opacity-60">#{pair.Request?.Number}</span>
					<span class={statusClass(pair.Response?.StatusCode)}>{pair.Response?.StatusCode || ""}</span>
				{:else}
					<span class="opacity-50">{pair?.failed ? "!" : pair === null ? "?" : "…"}</span>
				{/if}
			</button>
		{:else if roomy}
			<button
				type="button"
				class="relative block w-full border-b border-surface-500/15 py-2 pl-3 pr-2 text-left font-mono text-2xs {on
					? 'bg-primary-500/20'
					: 'active:bg-surface-200/70 dark:active:bg-surface-700/60'}"
				aria-current={on ? "true" : undefined}
				on:click={() => pick(id)}
			>
				{#if on}<span class="absolute bottom-0 left-0 top-0 w-[3px] bg-primary-500"></span>{/if}
				{#if pair && !pair.failed}
					<span class="flex items-baseline gap-2">
						<span class="opacity-60">#{pair.Request?.Number}</span>
						<span class="font-bold {METHOD_CLASS[pair.Request?.Method] ?? ''}">{pair.Request?.Method}</span>
						<span class="ml-auto {statusClass(pair.Response?.StatusCode)}">{pair.Response?.StatusCode || ""}</span>
					</span>
					<span class="mt-0.5 block break-all opacity-80">{pair.Request?.Host}{pair.Request?.Path}</span>
				{:else}
					<span class="opacity-50">{pair?.failed ? "Couldn't read this request" : pair === null ? "Request not found" : "Loading…"}</span>
				{/if}
			</button>
		{:else}
			<button
				type="button"
				class="relative flex h-7 w-full items-center gap-2 pl-2 pr-1 text-left font-mono text-2xs {on
					? 'bg-primary-500/20'
					: 'hover:bg-surface-200/70 dark:hover:bg-surface-700/60'}"
				aria-current={on ? "true" : undefined}
				on:click={() => pick(id)}
			>
				{#if on}<span class="absolute bottom-0 left-0 top-0 w-[3px] bg-primary-500"></span>{/if}
				{#if pair && !pair.failed}
					<span class="w-9 flex-none text-right opacity-60">#{pair.Request?.Number}</span>
					<span class="w-12 flex-none {METHOD_CLASS[pair.Request?.Method] ?? ''}">{pair.Request?.Method}</span>
					<span class="min-w-0 flex-1 truncate" title="{pair.Request?.Host}{pair.Request?.Path}"
						>{pair.Request?.Host}{pair.Request?.Path}</span
					>
					<span class="flex-none {statusClass(pair.Response?.StatusCode)}">{pair.Response?.StatusCode || ""}</span>
				{:else}
					<span class="min-w-0 flex-1 truncate opacity-50">{pair?.failed ? "Couldn't read this request" : pair === null ? "Request not found" : "Loading…"}</span>
				{/if}
			</button>
		{/if}
	{:else}
		<!-- The folded column is too narrow for it; the viewer beside says it. -->
		{#if !compact}<p class="px-2 py-3 text-center text-2xs opacity-60">No requests linked</p>{/if}
	{/each}
</div>

<script>
	// A phone's pick of a record's linked requests, above the pair: ‹ and ›
	// step one request, and so does a swipe (left for the next, right for the
	// previous; paneSwipe.js, as the panes below page). Tapping the request
	// opens the full list (`open`), which the evidence viewer lays over the
	// pair.
	import { onDestroy } from "svelte";
	import { fly } from "svelte/transition";
	import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-svelte";
	import { METHOD_CLASS, statusClass } from "../launchpad/format.js";
	import { swipePanes } from "../paneSwipe.js";
	import { createRetryableRead } from "../reconnectRead.js";
	import { service } from "../service/index.js";
	import { indexOfRequest, stepRequest } from "./requestStep.js";

	/** The linked requests' IDs. */
	export let ids = [];
	/** Reads a row, id -> Promise of a pair, or of its listed part (pairRows.js). */
	export let read;
	/** The picked request's ID. */
	export let selected = null;
	/** Whether the list is open. */
	export let open = false;

	// Which way the last step went: the next request comes in from that side.
	let direction = 0;
	function step(delta) {
		const next = stepRequest(ids, selected, delta);
		if (next === selected) return;
		direction = delta;
		selected = next;
		open = false;
	}

	const rowRead = createRetryableRead({
		read: (id) => read(id),
		onReconnect: (fn) => service.on("stream.open", fn),
	});
	onDestroy(rowRead.destroy);

	$: index = indexOfRequest(ids, selected);
	$: rowRead.sync(selected);
	$: pair = $rowRead.value;
	$: readFailed = $rowRead.failed;
</script>

<div
	class="logbook-stepper relative flex h-12 flex-none items-stretch overflow-hidden border-b border-surface-500/30 bg-surface-100 dark:bg-surface-800"
	use:swipePanes={{
		index: Math.max(0, index),
		count: ids.length,
		onChange: (next) => step(next - index),
	}}
>
	<button
		type="button"
		class="logbook-stepper-prev flex w-11 flex-none items-center justify-center disabled:opacity-25"
		aria-label="Previous request"
		disabled={index <= 0}
		on:click={() => step(-1)}><ChevronLeft size={18} /></button
	>
	{#key selected}
		<button
			type="button"
			class="logbook-stepper-current min-w-0 flex-1 px-1 text-left font-mono text-2xs"
			aria-expanded={open}
			aria-label="Linked requests"
			in:fly={{ x: direction * 48, duration: direction ? 180 : 0 }}
			on:click={() => (open = !open)}
		>
			<span class="flex items-baseline gap-2">
				{#if pair}
					<span class="opacity-60">#{pair.Request?.Number}</span>
					<span class="font-bold {METHOD_CLASS[pair.Request?.Method] ?? ''}">{pair.Request?.Method}</span>
					<span class={statusClass(pair.Response?.StatusCode)}>{pair.Response?.StatusCode || ""}</span>
				{/if}
				<span class="ml-auto flex flex-none items-center gap-0.5 font-sans opacity-60"
					>{index + 1} of {ids.length}<ChevronDown size={12} class={open ? "rotate-180" : ""} /></span
				>
			</span>
			<span class="mt-0.5 block truncate opacity-80">
				{#if pair === undefined}Loading…{:else if pair}{`${pair.Request?.Host ?? ""}${pair.Request?.Path ?? ""}`}{:else if readFailed}Couldn't read this request{:else}Request not found{/if}
			</span>
		</button>
	{/key}
	<button
		type="button"
		class="logbook-stepper-next flex w-11 flex-none items-center justify-center disabled:opacity-25"
		aria-label="Next request"
		disabled={index >= ids.length - 1}
		on:click={() => step(1)}><ChevronRight size={18} /></button
	>
</div>

<style>
	/* The request follows the finger while a swipe drags it (paneSwipe.js's
	   --swipe-dx), and settles back when it lets go. */
	:global(.logbook-stepper) {
		touch-action: pan-y;
	}
	:global(.logbook-stepper-current) {
		transform: translate3d(var(--swipe-dx, 0px), 0, 0);
		transition: transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
	}
	:global(.logbook-stepper[data-swiping] .logbook-stepper-current) {
		transition: none;
	}
</style>

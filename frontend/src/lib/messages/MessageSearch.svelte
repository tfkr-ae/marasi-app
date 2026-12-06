<script>
	// The Messages modal's search box, in the message list's bar: the text
	// goes to `search` (createMessageSearch in messageSearch.js), and the line
	// beside it says how many matched, or Marasi's query error. Escape in the
	// box clears it (taking Escape from the modal while the box has focus and
	// text); the next Escape closes the modal. The tooltip lists the fields
	// the kind's query can name.
	import { onDestroy } from "svelte";
	import { Search, X } from "lucide-svelte";
	import { interceptModalEscape } from "../overlayIsolation.js";
	import { searchStatus } from "./messageSearch.js";

	/** The kind's search store (createMessageSearch). */
	export let search;
	/** The fields the kind's query can name, for the tooltip. */
	export let fields = "";

	$: status = searchStatus($search);

	let input;
	let focused = false;

	/** Focuses the search input, or blurs it when it already has focus. */
	export function focus() {
		if (!input) return;
		if (document.activeElement === input) input.blur();
		else input.focus();
	}
	let releaseEscape = null;
	$: wantsEscape = focused && Boolean($search.text);
	$: if (wantsEscape && !releaseEscape) releaseEscape = interceptModalEscape(() => search.clear());
	$: if (!wantsEscape && releaseEscape) {
		releaseEscape();
		releaseEscape = null;
	}
	onDestroy(() => releaseEscape?.());

	function onKeydown(event) {
		if (event.key === "Enter") search.set(event.currentTarget.value, { now: true });
	}
</script>

<!-- At least 12rem wide, so a narrow list bar wraps its other controls
     below the search rather than squeezing it. -->
<div class="message-search flex min-w-[12rem] flex-1 basis-[12rem] items-center gap-2 pl-1">
	<Search size={14} class="shrink-0 opacity-70" />
	<input
		bind:this={input}
		class="h-8 min-w-[5rem] flex-1 border-0 bg-transparent p-0 font-mono text-xs focus:outline-none focus:ring-0"
		placeholder="Search messages"
		aria-label="Search messages"
		title={fields}
		spellcheck="false"
		autocomplete="off"
		value={$search.text}
		on:input={(e) => search.set(e.currentTarget.value)}
		on:keydown={onKeydown}
		on:focus={() => (focused = true)}
		on:blur={() => (focused = false)}
	/>
	{#if status}
		<span
			class="message-search-status min-w-0 max-w-[55%] truncate text-2xs {$search.error ? 'text-error-500' : 'opacity-60'}"
			title={status}>{status}</span
		>
	{/if}
	{#if $search.text}
		<button
			class="flex-none opacity-70 hover:opacity-100"
			title="Clear search"
			aria-label="Clear search"
			on:click={() => search.clear()}><X size={14} /></button
		>
	{/if}
</div>

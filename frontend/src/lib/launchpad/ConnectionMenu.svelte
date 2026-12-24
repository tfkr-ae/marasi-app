<script>
	// The Target strip's menu, at its right end: the other open connections,
	// and a new one for each launch. It keeps its place, disabled, while
	// there is nothing to pick.
	import { onDestroy, onMount } from "svelte";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { ChevronDown } from "lucide-svelte";
	import { openPageSheet } from "../overlayIsolation.js";
	import ConnectionDot from "./ConnectionDot.svelte";
	import { isOpen, kindText } from "./connections.js";
	import { toggleVariant } from "./format.js";

	/** connectionsOf's { current, all }. */
	export let connections;
	/** (id or null) => {} */
	export let onPick = () => {};

	const row = "flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-surface-500/15";
	$: ({ current, all } = connections);
	$: others = all.filter((connection) => isOpen(connection) && connection.ID !== current?.ID);
	$: empty = !others.length && !current;

	let open = false;
	let root;
	$: if (empty) open = false;
	// Android's Back closes the menu before it goes back a page.
	let releaseSheet = null;
	$: if (open && !releaseSheet) releaseSheet = openPageSheet(() => (open = false));
	$: if (!open && releaseSheet) {
		releaseSheet();
		releaseSheet = null;
	}
	onDestroy(() => releaseSheet?.());
	onMount(() => {
		const close = (event) => open && !root?.contains(event.target) && (open = false);
		window.addEventListener("pointerdown", close, true);
		return () => window.removeEventListener("pointerdown", close, true);
	});
	function onKeydown(event) {
		if (event.key !== "Escape" || !open) return;
		event.stopPropagation();
		open = false;
		root?.querySelector("button")?.focus();
	}
	function pick(id) {
		open = false;
		onPick(id);
	}
</script>

<!-- svelte-ignore a11y-no-static-element-interactions -->
<div class="relative w-7 flex-none border-l border-surface-300-600-token" bind:this={root} on:keydown={onKeydown}>
	<button
		type="button"
		class="lp-connection-menu btn btn-sm h-[calc(2.25rem-1px)] w-full p-0 {toggleVariant($modeCurrent, open)}"
		title={empty ? "No open connections" : "Launch connections"}
		aria-label="Launch connections"
		aria-haspopup="true"
		aria-expanded={open}
		disabled={empty}
		on:click={() => (open = !open)}><ChevronDown size={13} /></button
	>
	{#if open}
		<div class="absolute right-0 top-full z-50 max-h-72 w-72 overflow-y-auto border border-surface-500/30 bg-surface-50 py-1 shadow-xl dark:bg-surface-800" role="dialog" aria-label="Launch connections">
			{#if current}
				<button type="button" class={row} on:click={() => pick(null)}><span class="w-2 flex-none"></span>New for each launch</button>
			{/if}
			{#each others as connection (connection.ID)}
				<button type="button" class={row} on:click={() => pick(connection.ID)}>
					<ConnectionDot {connection} />
					<span class="min-w-0 flex-1 break-all font-mono">{connection.Name}</span>
					<span class="flex-none text-2xs text-dim-60">{kindText(connection)}</span>
				</button>
			{/each}
		</div>
	{/if}
</div>

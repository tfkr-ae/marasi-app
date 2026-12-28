<script>
	// The selected extension's log, oldest first: the lines Marasi keeps, then
	// live ones. It stays at the newest line unless scrolled up.
	import { afterUpdate, beforeUpdate } from "svelte";
	import { extensionsStore } from "../../stores/extensionsStore.js";
	import { shortTime } from "../launchpad/format.js";
	import { LEVEL_TONE } from "./logLines.js";

	/** Every tab gets it; this one reads what the store holds of it. */
	export const ext = undefined;

	const NEAR_END_PX = 24;
	let list;
	let atEnd = true;
	beforeUpdate(() => {
		if (list) atEnd = list.scrollHeight - list.scrollTop - list.clientHeight < NEAR_END_PX;
	});
	afterUpdate(() => {
		if (list && atEnd) list.scrollTop = list.scrollHeight;
	});
	$: logs = $extensionsStore.logs;
</script>

<div class="h-full overflow-auto" bind:this={list} data-testid="extension-logs">
	{#each logs ?? [] as line}
		<div class="flex items-baseline gap-3 border-b border-surface-300/60 px-4 py-1.5 text-xs dark:border-surface-600/60">
			<span class="w-10 flex-none text-2xs font-semibold {LEVEL_TONE[line.level] ?? 'opacity-60'}">{line.level.toUpperCase()}</span>
			<span class="min-w-0 flex-1 whitespace-pre-wrap break-words">{line.text}<span class="ml-1 text-2xs opacity-60">· {line.source}</span></span>
			<span class="flex-none font-mono text-2xs tabular-nums opacity-60">{shortTime(line.time)}</span>
		</div>
	{:else}
		{#if logs}<p class="px-4 py-3 text-xs opacity-60">No messages yet</p>{/if}
	{/each}
</div>

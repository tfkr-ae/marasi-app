<script>
	// The selected extension's log, oldest first: the lines Marasi keeps, then
	// live ones, with those its interface logged here. It stays at the newest line unless scrolled up.
	import { afterUpdate, beforeUpdate } from "svelte";
	import { shortTime } from "../launchpad/format.js";
	import { withInterfaceLines } from "../../stores/createInterfaceLogs.js";
	import { interfaceLogs } from "../../stores/interfaceLogsStore.js";
	import LogLevel from "./LogLevel.svelte";

	export let ext;

	const NEAR_END_PX = 24;
	let list;
	let atEnd = true;
	beforeUpdate(() => {
		if (list) atEnd = list.scrollHeight - list.scrollTop - list.clientHeight < NEAR_END_PX;
	});
	afterUpdate(() => {
		if (list && atEnd) list.scrollTop = list.scrollHeight;
	});
	$: logs = ext.logs && withInterfaceLines(ext.logs, $interfaceLogs[ext.id]);
</script>

<div class="h-full overflow-auto" bind:this={list} data-testid="extension-logs">
	{#each logs ?? [] as line}
		<div class="flex items-baseline gap-3 border-b border-surface-300/60 px-4 py-1.5 text-xs dark:border-surface-600/60">
			<LogLevel level={line.level} />
			<span class="min-w-0 flex-1 whitespace-pre-wrap break-words">{line.text}<span class="ml-1 text-2xs text-dim-60">· {line.source === "interface" ? "Interface" : line.source}</span></span>
			<span class="flex-none font-mono text-2xs tabular-nums text-dim-60">{shortTime(line.time)}</span>
		</div>
	{:else}
		{#if logs}<p class="px-4 py-3 text-xs text-dim-60">No messages yet</p>{/if}
	{/each}
</div>

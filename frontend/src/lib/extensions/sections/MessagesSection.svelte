<script>
	// The extension's newest log lines, and the way to all of them.
	import { extensionsStore } from "../../../stores/extensionsStore.js";
	import { shortTime } from "../../launchpad/format.js";
	import LogLevel from "../LogLevel.svelte";
	import Section from "./Section.svelte";

	export let ext;
	const SHOWN = 5;
	$: logs = ext.logs;
</script>

<Section title="Latest messages">
	<svelte:fragment slot="end">
		{#if logs?.length}
			<button type="button" class="text-dim-60 underline underline-offset-2 hover:text-current" on:click={() => extensionsStore.setTab("logs")}>All logs</button>
		{/if}
	</svelte:fragment>
	{#if logs?.length}
		<ul class="divide-y divide-surface-500/20">
			{#each logs.slice(-SHOWN).reverse() as line}
				<li class="flex items-baseline gap-3 py-1.5">
					<LogLevel level={line.level} />
					<span class="line-clamp-3 min-w-0 flex-1 break-words">{line.text}</span>
					<span class="flex-none font-mono text-2xs tabular-nums text-dim-60">{shortTime(line.time)}</span>
				</li>
			{/each}
		</ul>
	{:else if logs}
		<p class="text-dim-60">No messages yet</p>
	{/if}
</Section>

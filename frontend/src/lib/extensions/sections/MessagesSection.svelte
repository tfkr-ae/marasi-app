<script>
	// The extension's newest log lines, and the way to all of them.
	import { extensionsStore } from "../../../stores/extensionsStore.js";
	import { shortTime } from "../../launchpad/format.js";
	import { LEVEL_TONE } from "../logLines.js";
	import Section from "./Section.svelte";

	/** Every section gets it; this one reads what the store holds of it. */
	export const ext = undefined;
	const SHOWN = 5;
	$: logs = $extensionsStore.logs;
</script>

<Section title="Latest messages">
	<svelte:fragment slot="end">
		{#if logs?.length}
			<button type="button" class="opacity-60 underline underline-offset-2 hover:opacity-100" on:click={() => extensionsStore.setTab("logs")}>All logs</button>
		{/if}
	</svelte:fragment>
	{#if logs?.length}
		<ul class="divide-y divide-surface-500/20">
			{#each logs.slice(-SHOWN).reverse() as line}
				<li class="flex items-baseline gap-3 py-1.5">
					<span class="line-clamp-3 min-w-0 flex-1 break-words {LEVEL_TONE[line.level] ?? ''}">{line.text}</span>
					<span class="flex-none font-mono text-2xs tabular-nums opacity-60">{shortTime(line.time)}</span>
				</li>
			{/each}
		</ul>
	{:else if logs}
		<p class="opacity-60">No messages yet</p>
	{/if}
</Section>

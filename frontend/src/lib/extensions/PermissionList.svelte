<script>
	// What an extension may do, in plain language, and whether that lets it
	// send project data out.
	import { TriangleAlert } from "lucide-svelte";
	import { exfiltrates, permissionText } from "./extensionText.js";

	export let permissions = [];
</script>

{#if permissions.length}
	<ul class="divide-y divide-surface-500/20 text-xs">
		{#each permissions as permission (permission)}
			<li class="flex items-baseline gap-x-3 py-1.5">
				<span class="min-w-0 flex-1">{permissionText(permission)}</span>
				<span class="flex-none font-mono text-2xs opacity-60">{permission}</span>
			</li>
		{/each}
	</ul>
{:else}
	<p class="text-xs opacity-60">None</p>
{/if}
{#if exfiltrates(permissions)}
	<p class="mt-2 flex items-start gap-2 bg-warning-500/20 px-3 py-2 text-xs font-semibold">
		<TriangleAlert size={14} class="mt-px flex-none text-warning-800 dark:text-warning-400" aria-hidden="true" />
		Can send project data outside Marasi
	</p>
{/if}

<script>
	// What an extension may do, in plain language, and whether that lets it
	// send project data out. With `replaced`, the permissions of the approved
	// version it replaced, the new ones come first, marked. `opens` is for an
	// approval that lets an interface run as well.
	import { TriangleAlert } from "lucide-svelte";
	import { approvalWarns, permissionRows, permissionText } from "./extensionText.js";

	export let permissions = [];
	export let replaced = null;
	export let opens = false;

	$: warns = approvalWarns(permissions, { opens });
</script>

{#if permissions.length}
	<ul class="divide-y divide-surface-500/20 text-xs">
		{#each permissionRows(permissions, replaced) as { permission, added } (permission)}
			<li class="flex items-baseline gap-x-3 py-1.5">
				{#if added}<span class="flex-none bg-primary-500 px-1 py-px text-3xs font-bold uppercase leading-none text-white">New</span>{/if}
				<span class="min-w-0 flex-1">{permissionText(permission)}</span>
				<span class="flex-none font-mono text-2xs text-dim-60">{permission}</span>
			</li>
		{/each}
	</ul>
{:else}
	<p class="text-xs text-dim-60">None</p>
{/if}
{#if warns}
	<p class="mt-2 flex items-start gap-2 bg-warning-500/20 px-3 py-2 text-xs font-semibold">
		<TriangleAlert size={14} class="mt-px flex-none text-warning-800 dark:text-warning-400" aria-hidden="true" />
		<span>
			Can send project data outside Marasi
			{#if warns === "interface"}<span class="block font-normal">Its interface can read project data. Approve it only if you trust the author.</span>{/if}
		</span>
	</p>
{/if}

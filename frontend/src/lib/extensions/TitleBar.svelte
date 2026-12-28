<script>
	// The title bar of an extension or a library package: its name, version
	// and package, then its controls (the slot) and the bin on one centre line.
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { Trash2 } from "lucide-svelte";
	import { primaryVariant } from "../launchpad/format.js";
	import { phoneWidth } from "../platform.js";

	export let item;
	/** What the bin does, in words. */
	export let removeLabel;
	export let onRemove;
</script>

<header class="flex h-12 flex-none items-center gap-2 border-b border-surface-500/30 px-4" data-testid="extension-header">
	<h1 class="min-w-0 flex-initial truncate text-sm font-bold" title="{item.name} · {item.packageId}">{item.name}</h1>
	<span class="{$phoneWidth ? 'max-w-[20%]' : 'max-w-[30%]'} flex-none truncate font-mono text-2xs text-dim-60" title={item.version}>{item.version}</span>
	<span class="min-w-0 flex-1 truncate font-mono text-2xs text-dim-60">{$phoneWidth ? "" : item.packageId}</span>
	<slot />
	<button type="button" class="btn btn-sm flex-none px-2.5 {primaryVariant($modeCurrent)}" title={removeLabel} aria-label={removeLabel} on:click={onRemove}>
		<span class="flex h-5 items-center"><Trash2 size={14} aria-hidden="true" /></span>
	</button>
</header>

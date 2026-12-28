<script>
	// One row of the Extensions sidebar. `dot` is a status's colour class,
	// `note` a word or two before the version.
	import { reveal } from "../dock/dock.js";

	export let item;
	export let on = false;
	export let dot = "";
	export let dotTitle = "";
	export let note = "";
	export let tone = "opacity-60";
	export let onPick;
</script>

<button
	type="button"
	role="option"
	aria-selected={on}
	data-dock-pick
	data-testid="extension-row"
	class="ext-row relative flex w-full items-center gap-2 border-b border-surface-500/20 px-3 py-1.5 text-left text-2xs {on
		? 'bg-primary-500/10'
		: 'hover:bg-surface-200/70 dark:hover:bg-surface-700/60'}"
	title={item.packageId}
	use:reveal={on}
	on:click={onPick}
>
	{#if on}<span class="absolute bottom-0 left-0 top-0 w-[3px] bg-primary-500"></span>{/if}
	{#if dot}<span class="h-2 w-2 flex-none rounded-full {dot}" title={dotTitle}></span>{/if}
	<span class="min-w-0 flex-1 truncate font-semibold">{item.name}</span>
	{#if note}<span class="flex-none text-3xs {tone}">{note}</span>{/if}
	<span class="max-w-[40%] flex-none truncate font-mono text-3xs opacity-60">{item.version}</span>
</button>

<style>
	:global(html.mobile) .ext-row {
		padding-top: 0.625rem;
		padding-bottom: 0.625rem;
		font-size: 0.75rem;
	}
</style>

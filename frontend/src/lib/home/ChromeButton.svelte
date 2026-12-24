<script>
	// Start Chrome, with a menu of the custom profiles when there are any.
	// Home's header shows it, or the capture checklist in its place; never both.
	import { createEventDispatcher } from "svelte";
	import { modeCurrent, popup } from "@skeletonlabs/skeleton";
	import { ChevronDown } from "lucide-svelte";
	import { ChromeIcon } from "svelte-feather-icons";
	import { primaryVariant } from "../launchpad/format.js";
	export let profiles = [];
	/** Fill the row, icon and text at its left edge. */
	export let wide = false;
	/** Off while there is no listener for Chrome to use. */
	export let disabled = false;
	const dispatch = createEventDispatcher();

	$: primary = `btn btn-sm text-xs !px-3 !py-1.5 gap-1.5 whitespace-nowrap ${primaryVariant($modeCurrent)}`;
	const chromeProfilesPopup = { event: "click", target: "chromeProfilesPopup", placement: "bottom-end" };
</script>

<div class="chrome-start flex overflow-hidden {wide ? 'w-full' : ''}">
	<button
		type="button"
		class="{primary} {wide ? 'flex-1 !justify-start' : ''}"
		class:rounded-none={profiles.length > 0}
		{disabled}
		on:click={() => dispatch("start", "")}
	>
		<ChromeIcon size="14" /><span>Start Chrome</span>
	</button>
	{#if profiles.length > 0}
		<button
			type="button"
			class="{primary} rounded-none !px-2"
			{disabled}
			use:popup={chromeProfilesPopup}
			aria-label="Start Chrome with custom profile"
			title="Start with custom profile"
		>
			<ChevronDown size={14} aria-hidden="true" />
		</button>
	{/if}
</div>
<div class="card z-10 w-48 bg-surface-100-800-token shadow-xl" data-popup="chromeProfilesPopup">
	{#each profiles as profile}
		<button
			type="button"
			class="w-full px-3 py-2 text-left text-xs hover:variant-soft-primary focus:variant-soft-primary"
			on:click={() => dispatch("start", profile)}>{profile}</button
		>
	{/each}
</div>

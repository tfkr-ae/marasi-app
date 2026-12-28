<script>
	// The strips under the header: what the selected extension waits for, or
	// its error (stripsOf). `actions` gives a strip its buttons by its key:
	// { approval: [{ label, onClick, primary, disabled }] }.
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { neutralVariant, primaryVariant } from "../launchpad/format.js";
	import { interfacesAllowed } from "../../stores/interfacesAllowedStore.js";
	import { stripsOf } from "./extensionText.js";

	export let ext;
	export let actions = {};
	/** Whether its interface wasn't started (stripsOf). */
	export let held = false;

	const TONES = { warning: "bg-warning-500/20", error: "bg-error-500/15", neutral: "bg-surface-100 dark:bg-surface-800" };
</script>

{#each stripsOf(ext, { held, interfacesOff: !$interfacesAllowed }) as strip (strip.key)}
	<div
		class="ext-strip flex max-h-40 flex-none flex-wrap items-center gap-2 overflow-auto border-b border-surface-500/30 px-4 py-2 text-xs {TONES[strip.tone]}"
		data-testid="extension-strip"
	>
		<p role="status" class="ext-strip-text min-w-0 {strip.mono ? 'whitespace-pre-wrap break-words font-mono text-2xs' : 'font-semibold'}">{strip.text}</p>
		{#if actions[strip.key]}
			<div class="flex max-w-full flex-none flex-wrap gap-2">
				{#each actions[strip.key] as action (action.label)}
					<button type="button" class="btn btn-sm max-w-full {action.primary ? primaryVariant($modeCurrent) : neutralVariant($modeCurrent)}" title={action.label} disabled={action.disabled} on:click={action.onClick}
						><span class="truncate">{action.label}</span></button
					>
				{/each}
			</div>
		{/if}
	</div>
{/each}

<style>
	.ext-strip-text {
		flex: 1 1 14rem;
	}
</style>

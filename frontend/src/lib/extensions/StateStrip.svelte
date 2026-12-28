<script>
	// The strips under the header: what the selected extension waits for, or
	// its error (stripsOf). `actions` gives a strip its buttons by its key:
	// { approval: [{ label, onClick, primary, disabled }] }.
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { neutralVariant, primaryVariant } from "../launchpad/format.js";
	import { stripsOf } from "./extensionText.js";

	export let ext;
	export let actions = {};

	const TONES = { warning: "bg-warning-500/20", error: "bg-error-500/15", neutral: "bg-surface-100 dark:bg-surface-800" };
</script>

{#each stripsOf(ext) as strip (strip.key)}
	<div
		class="ext-strip flex max-h-40 flex-none flex-wrap items-center gap-2 overflow-auto border-b border-surface-500/30 px-4 py-2 text-xs {TONES[strip.tone]}"
		role="status"
		data-testid="extension-strip"
	>
		<p class="ext-strip-text min-w-0 {strip.mono ? 'whitespace-pre-wrap break-words font-mono text-2xs' : 'font-semibold'}">{strip.text}</p>
		{#if actions[strip.key]}
			<div class="flex flex-none flex-wrap gap-2">
				{#each actions[strip.key] as action (action.label)}
					<button type="button" class="btn btn-sm {action.primary ? primaryVariant($modeCurrent) : neutralVariant($modeCurrent)}" disabled={action.disabled} on:click={action.onClick}
						>{action.label}</button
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

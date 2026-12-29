<script>
	// Inline status and resolution strip for a conflicted or detached tool
	// document (Drawing or Recipe), rendered directly below DocumentTabs.
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { neutralVariant, primaryVariant } from "../launchpad/format.js";

	/** Current document ({ id, name, conflict, detached, saving }). */
	export let doc = null;
	/** "drawing" or "recipe", for copy. */
	export let noun = "document";
	/** True while a resolution action is running. */
	export let busy = false;
	export let onKeepMine = () => {};
	export let onLoadTheirs = () => {};
	export let onSaveCopy = () => {};
	export let onSaveAsNew = () => {};
	export let onDiscard = () => {};

	const focusRing =
		"focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary-500";
	$: primary = `btn btn-sm rounded-none py-0.5 ${focusRing} ${primaryVariant($modeCurrent)}`;
	$: neutral = `btn btn-sm rounded-none py-0.5 ${focusRing} ${neutralVariant($modeCurrent)}`;
	$: disabled = busy || Boolean(doc?.saving);
</script>

{#if doc?.conflict}
	<div
		class="flex flex-wrap items-center gap-2 border-b border-surface-500/20 bg-warning-500/20 px-3 py-1.5 text-xs"
		role="status"
		aria-live="polite"
		data-testid="document-conflict-banner"
	>
		<span class="h-2 w-2 shrink-0 rounded-full bg-warning-500" aria-hidden="true"></span>
		<span class="min-w-0 flex-1">
			<span class="font-semibold">Changed on another client.</span>
			<span class="opacity-80">Autosave is paused until you resolve this {noun}.</span>
		</span>
		<div class="flex flex-wrap items-center gap-1.5">
			<button
				type="button"
				class={primary}
				{disabled}
				data-testid="conflict-keep-mine"
				on:click={onKeepMine}
			>
				Keep mine
			</button>
			<button
				type="button"
				class={neutral}
				{disabled}
				data-testid="conflict-load-theirs"
				on:click={onLoadTheirs}
			>
				Load theirs
			</button>
			<button
				type="button"
				class={neutral}
				{disabled}
				data-testid="conflict-save-copy"
				on:click={onSaveCopy}
			>
				Save mine as a copy
			</button>
		</div>
	</div>
{:else if doc?.detached}
	<div
		class="flex flex-wrap items-center gap-2 border-b border-surface-500/20 bg-warning-500/20 px-3 py-1.5 text-xs"
		role="status"
		aria-live="polite"
		data-testid="document-detached-banner"
	>
		<span class="h-2 w-2 shrink-0 rounded-full bg-warning-500" aria-hidden="true"></span>
		<span class="min-w-0 flex-1">
			<span class="font-semibold">Deleted on another client.</span>
			<span class="opacity-80">Your unsaved edits are still here.</span>
		</span>
		<div class="flex flex-wrap items-center gap-1.5">
			<button
				type="button"
				class={primary}
				{disabled}
				data-testid="detached-save-new"
				on:click={onSaveAsNew}
			>
				Save as new
			</button>
			<button
				type="button"
				class={neutral}
				{disabled}
				data-testid="detached-discard"
				on:click={onDiscard}
			>
				Discard
			</button>
		</div>
	</div>
{/if}

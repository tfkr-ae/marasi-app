<script>
	// Inline status and resolution strip for a conflicted or detached tool
	// document (Drawing or Recipe), rendered directly below DocumentTabs.
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { neutralVariant, primaryVariant } from "../launchpad/format.js";

	/** Current document ({ id, name, conflict, detached, saving }). */
	export let doc = null;
	/** Currently running resolution action: "keep" | "theirs" | "copy" | "saveNew" | "discard" | null. */
	export let activeAction = null;
	export let onKeepMine = () => {};
	export let onLoadTheirs = () => {};
	export let onSaveCopy = () => {};
	export let onSaveAsNew = () => {};
	export let onDiscard = () => {};

	const focusRing =
		"focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary-500";
	$: primary = `btn btn-sm rounded-none py-0.5 ${focusRing} ${primaryVariant($modeCurrent)}`;
	$: neutral = `btn btn-sm rounded-none py-0.5 ${focusRing} ${neutralVariant($modeCurrent)}`;
	$: disabled = Boolean(activeAction) || Boolean(doc?.saving);
</script>

{#if doc?.conflict}
	<div
		class="flex flex-wrap items-center gap-2 border-b border-surface-500/20 bg-warning-500/20 px-3 py-1.5 text-xs"
		data-testid="document-conflict-banner"
	>
		<span class="h-2 w-2 shrink-0 rounded-full bg-warning-500" aria-hidden="true"></span>
		<span class="min-w-0 flex-1" role="status" aria-live="polite">
			<span class="font-semibold">Changed on another client</span>
			<span class="text-dim-80"> · autosave paused</span>
		</span>
		<div class="flex flex-wrap items-center gap-1.5">
			<button
				type="button"
				class={primary}
				{disabled}
				aria-busy={activeAction === "keep"}
				data-testid="conflict-keep-mine"
				on:click={onKeepMine}
			>
				{activeAction === "keep" ? "Saving…" : "Keep mine"}
			</button>
			<button
				type="button"
				class={neutral}
				{disabled}
				aria-busy={activeAction === "theirs"}
				data-testid="conflict-load-theirs"
				on:click={onLoadTheirs}
			>
				{activeAction === "theirs" ? "Loading…" : "Load theirs"}
			</button>
			<button
				type="button"
				class={neutral}
				{disabled}
				aria-busy={activeAction === "copy"}
				data-testid="conflict-save-copy"
				on:click={onSaveCopy}
			>
				{activeAction === "copy" ? "Saving…" : "Save mine as a copy"}
			</button>
		</div>
	</div>
{:else if doc?.detached}
	<div
		class="flex flex-wrap items-center gap-2 border-b border-surface-500/20 bg-warning-500/20 px-3 py-1.5 text-xs"
		data-testid="document-detached-banner"
	>
		<span class="h-2 w-2 shrink-0 rounded-full bg-warning-500" aria-hidden="true"></span>
		<span class="min-w-0 flex-1" role="status" aria-live="polite">
			<span class="font-semibold">Deleted on another client</span>
			<span class="text-dim-80"> · local edits kept</span>
		</span>
		<div class="flex flex-wrap items-center gap-1.5">
			<button
				type="button"
				class={primary}
				{disabled}
				aria-busy={activeAction === "saveNew"}
				data-testid="detached-save-new"
				on:click={onSaveAsNew}
			>
				{activeAction === "saveNew" ? "Saving…" : "Save as new"}
			</button>
			<button
				type="button"
				class={neutral}
				{disabled}
				aria-busy={activeAction === "discard"}
				data-testid="detached-discard"
				on:click={onDiscard}
			>
				{activeAction === "discard" ? "Discarding…" : "Discard"}
			</button>
		</div>
	</div>
{/if}

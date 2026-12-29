<script>
	// Calm inline banners for Workshop → Rigs:
	// - Conflict (`409 rig_changed` / external change): right-aligned Reload / Overwrite
	// - Untrusted rig: right-aligned Approve & Run (never runs code on save)
	// - Minified / bundled HTML: right-aligned Edit anyway toggle
	// - Save / load / runtime errors
	// Every action group uses `ml-auto` so actions stay right-aligned even when wrapped.
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { AlertTriangle, LockOpen, RefreshCw, ShieldAlert } from "lucide-svelte";
	import { neutralVariant, primaryVariant } from "../launchpad/format.js";

	export let rig = null;
	export let session = null;
	export let minifiedLocked = false;
	export let activeFile = null;
	export let onReloadFromProject = () => {};
	export let onOverwrite = () => {};
	export let onApproveAndRun = () => {};
	export let onUnlockMinified = () => {};

	$: primary = primaryVariant($modeCurrent);
	$: neutral = neutralVariant($modeCurrent);
	$: busy = Boolean(session?.saving || session?.loading);
</script>

{#if session?.conflict}
	<div
		class="flex flex-none flex-wrap items-center gap-2 border-b border-surface-500/30 bg-warning-500/20 px-3 py-2 text-xs"
		role="alert"
		data-testid="workshop-conflict-banner"
	>
		<div class="flex min-w-0 flex-1 items-center gap-2">
			<AlertTriangle size={14} class="flex-none text-warning-800 dark:text-warning-400" aria-hidden="true" />
			<span class="min-w-0 font-medium">
				{#if session.removedExternally}
					This rig was removed from the project while you had unsaved edits.
				{:else}
					This rig changed in the project while you had unsaved edits.
				{/if}
			</span>
		</div>
		<div class="ml-auto flex flex-none flex-wrap gap-2">
			<button
				type="button"
				class="btn btn-sm {neutral}"
				disabled={busy}
				data-testid="workshop-conflict-reload"
				on:click={onReloadFromProject}
			>
				<RefreshCw size={13} class="mr-1" aria-hidden="true" />
				Reload from project
			</button>
			{#if !session.removedExternally}
				<button
					type="button"
					class="btn btn-sm {primary}"
					disabled={busy}
					data-testid="workshop-conflict-overwrite"
					on:click={onOverwrite}
				>
					Overwrite with my edits
				</button>
			{/if}
		</div>
	</div>
{/if}

{#if rig?.status === "untrusted"}
	<div
		class="flex flex-none flex-wrap items-center gap-2 border-b border-surface-500/30 bg-warning-500/20 px-3 py-2 text-xs"
		role="status"
		data-testid="workshop-untrusted-banner"
	>
		<div class="flex min-w-0 flex-1 items-center gap-2">
			<ShieldAlert size={14} class="flex-none text-warning-800 dark:text-warning-400" aria-hidden="true" />
			<span class="min-w-0">
				<span class="font-semibold">Untrusted rig.</span>
				Saving updates package files without running Lua or interface HTML until approved.
			</span>
		</div>
		<div class="ml-auto flex flex-none flex-wrap gap-2">
			<button
				type="button"
				class="btn btn-sm {primary}"
				disabled={busy}
				data-testid="workshop-approve-run"
				on:click={onApproveAndRun}
			>
				Approve &amp; Run
			</button>
		</div>
	</div>
{/if}

{#if session?.saveError || session?.loadError || (rig?.status === "error" && rig?.error)}
	<div
		class="max-h-32 flex-none overflow-auto border-b border-surface-500/30 bg-error-500/15 px-3 py-2 font-mono text-2xs whitespace-pre-wrap break-words text-error-600 dark:text-error-400"
		role="alert"
		data-testid="workshop-rig-error-banner"
	>
		{session?.saveError || session?.loadError || rig?.error}
	</div>
{/if}

{#if minifiedLocked && activeFile}
	<div
		class="flex flex-none flex-wrap items-center gap-2 border-b border-surface-500/30 bg-surface-100 px-3 py-1.5 text-xs dark:bg-surface-800"
		role="status"
		data-testid="workshop-minified-banner"
	>
		<span class="min-w-0 flex-1 text-dim-70">
			<span class="font-mono font-semibold text-current">{activeFile}</span> looks bundled or minified and opened read-only.
		</span>
		<div class="ml-auto flex flex-none flex-wrap gap-2">
			<button
				type="button"
				class="btn btn-sm {neutral}"
				data-testid="workshop-edit-anyway"
				on:click={onUnlockMinified}
			>
				<LockOpen size={13} class="mr-1" aria-hidden="true" />
				Edit anyway
			</button>
		</div>
	</div>
{/if}

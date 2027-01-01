<script>
	// Settings → Waypoints: hosts-style CodeMirror editor with syntax
	// highlighting, live client + server line-numbered validation, explicit
	// Save (⌘S / Ctrl+S) and Revert, live sync with concurrent-edit protection,
	// and store-level dirty reporting for unsaved-changes guards.
	import { onDestroy } from "svelte";
	import { getModalStore, getToastStore, modeCurrent } from "@skeletonlabs/skeleton";
	import { waypoints, marasiConfig } from "../../stores.js";
	import { neutralVariant, primaryVariant } from "../launchpad/format.js";
	import { isSuperseded, serviceErrorMessage } from "../service/errors.js";
	import { toastDone, toastError } from "../toasts.js";
	import WaypointsEditor from "./WaypointsEditor.svelte";
	import { parseServerWaypointErrors, validateWaypointsText } from "./hosts.js";
	import {
		activeWaypointCountLabel,
		applyDraftEdit,
		applySaveSuccess,
		formatWaypointError,
		isDraftDirty,
		reconcileWaypointSync,
	} from "./editorSync.js";

	const toastStore = getToastStore();
	const modalStore = getModalStore();

	let saving = false;
	let serverErrors = [];
	let resetKey = 0;

	let sync = {
		initialized: false,
		draftText: "",
		syncedSavedText: "",
		lastRemoteRevision: 0,
		changedElsewhere: false,
	};

	$: {
		const prevInitialized = sync.initialized;
		const nextSync = reconcileWaypointSync(sync, {
			text: $waypoints.text,
			loaded: $waypoints.loaded,
			remoteRevision: $waypoints.remoteRevision,
			saving,
		});
		if (nextSync !== sync) {
			sync = nextSync;
			// Reset CodeMirror undo history on project switch / fresh load.
			if (!nextSync.initialized || (!prevInitialized && nextSync.initialized)) {
				serverErrors = [];
				resetKey += 1;
			}
		}
	}

	$: dirty = sync.initialized && isDraftDirty(sync.draftText, $waypoints.text);
	$: waypoints.setDirty(dirty);

	$: validation = validateWaypointsText(sync.draftText);
	$: activeErrors = validation.errors.length > 0 ? validation.errors : serverErrors;
	$: errorLines = activeErrors.map((e) => e.line).filter((n) => n > 0);
	$: canSave = dirty && validation.valid && serverErrors.length === 0 && !saving;

	$: primary = primaryVariant($modeCurrent);
	$: neutral = neutralVariant($modeCurrent);
	$: saveShortcut = $marasiConfig?.DesktopOS === "darwin" ? "⌘S" : "Ctrl+S";

	function onEditorChange(event) {
		sync = applyDraftEdit(sync, event.detail, $waypoints.text);
		if (serverErrors.length > 0) serverErrors = [];
	}

	async function save() {
		if (!canSave) return;
		const submitted = sync.draftText;
		saving = true;
		serverErrors = [];
		try {
			await waypoints.saveText(submitted);
			sync = applySaveSuccess(sync, {
				submitted,
				savedText: $waypoints.text,
				remoteRevision: $waypoints.remoteRevision,
			});
			toastDone(toastStore, "Waypoints saved");
		} catch (err) {
			if (isSuperseded(err)) return;
			const parsed = parseServerWaypointErrors(err);
			if (parsed.length > 0) {
				serverErrors = parsed;
				return;
			}
			console.error("Saving waypoints failed:", err);
			toastError(toastStore, "Waypoints not saved", serviceErrorMessage(err, "could not save waypoints"));
		} finally {
			saving = false;
		}
	}

	function revert() {
		if (!dirty || saving) return;
		sync = {
			...sync,
			draftText: $waypoints.text,
			syncedSavedText: $waypoints.text,
			changedElsewhere: false,
		};
		serverErrors = [];
	}

	function reloadFromRemote() {
		sync = {
			...sync,
			draftText: $waypoints.text,
			syncedSavedText: $waypoints.text,
			lastRemoteRevision: $waypoints.remoteRevision,
			changedElsewhere: false,
		};
		serverErrors = [];
	}

	/** Discards unsaved edits (used by Settings' navigation guard). */
	export function discardEdits() {
		sync = {
			...sync,
			draftText: $waypoints.text,
			syncedSavedText: $waypoints.text,
			changedElsewhere: false,
		};
		serverErrors = [];
		waypoints.setDirty(false);
	}

	function onWindowKeydown(event) {
		if (event.defaultPrevented || $modalStore.length > 0) return;
		if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key?.toLowerCase() === "s") {
			event.preventDefault();
			save();
		}
	}

	onDestroy(() => {
		waypoints.setDirty(false);
	});
</script>

<svelte:window on:keydown={onWindowKeydown} />

<div class="waypoints-section flex min-h-[22rem] flex-1 flex-col gap-3" data-testid="waypoints-section">
	<div class="waypoints-head flex flex-wrap items-start justify-between gap-3">
		<div class="min-w-0 flex-1">
			<h3 class="text-sm font-bold">Waypoints</h3>
			<p class="mt-0.5 text-xs text-dim-70">
				Redirect target hosts like <code class="font-mono">/etc/hosts</code>:
				<code class="font-mono">&lt;override&gt; &lt;hostname&gt; [hostname…]</code>.
				Optional <code class="font-mono">:port</code>; comments start with <code class="font-mono">#</code>.
			</p>
		</div>
		<div class="waypoints-actions flex shrink-0 items-center gap-2">
			{#if dirty}
				<button
					type="button"
					class="btn btn-sm {neutral}"
					disabled={saving}
					data-testid="waypoints-revert"
					on:click={revert}
				>
					Revert
				</button>
			{/if}
			<button
				type="button"
				class="btn btn-sm {primary}"
				disabled={!canSave}
				data-testid="waypoints-save"
				on:click={save}
			>
				<span>{saving ? "Saving…" : "Save"}</span>
				<span
					class="waypoints-shortcut key-hints ml-1.5 font-mono text-2xs text-dim-80"
					aria-hidden="true"
				>
					{saveShortcut}
				</span>
			</button>
		</div>
	</div>

	{#if sync.changedElsewhere}
		<div
			class="flex flex-wrap items-center justify-between gap-2 border border-warning-500/40 bg-warning-500/15 px-3 py-2 text-xs"
			role="status"
			data-testid="waypoints-changed-banner"
		>
			<span>Waypoints changed elsewhere</span>
			<button
				type="button"
				class="btn btn-sm {neutral}"
				data-testid="waypoints-reload"
				on:click={reloadFromRemote}
			>
				Reload
			</button>
		</div>
	{/if}

	<div
		class="waypoints-editor-box min-h-[14rem] flex-1 overflow-hidden border {activeErrors.length > 0
			? 'border-error-500'
			: 'border-surface-300 dark:border-surface-600'}"
	>
		<WaypointsEditor
			value={sync.draftText}
			{errorLines}
			{resetKey}
			on:change={onEditorChange}
			on:save={save}
		/>
	</div>

	<div
		class="waypoints-status min-h-[1.5rem] text-xs"
		role="status"
		aria-live="polite"
		data-testid="waypoints-status"
	>
		{#if activeErrors.length > 0}
			<ul class="max-h-28 space-y-0.5 overflow-y-auto text-error-600 dark:text-error-400" data-testid="waypoints-errors">
				{#each activeErrors as err}
					<li class="font-mono break-words [overflow-wrap:anywhere]">{formatWaypointError(err)}</li>
				{/each}
			</ul>
		{:else}
			<div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-dim-70">
				<span data-testid="waypoints-count">{activeWaypointCountLabel(validation.items.length)}</span>
				{#if dirty}
					<span class="font-medium text-warning-800 dark:text-warning-400" data-testid="waypoints-dirty">
						· Unsaved changes
					</span>
				{/if}
			</div>
		{/if}
	</div>
</div>

<style>
	:global(html.mobile .waypoints-shortcut) {
		display: none;
	}
	@media (max-width: 40rem) {
		:global(html.mobile .waypoints-section) {
			min-height: 0;
		}
		:global(html.mobile .waypoints-editor-box) {
			min-height: 8rem;
		}
		:global(html.mobile .waypoints-head) {
			flex-direction: column;
			align-items: stretch;
		}
		:global(html.mobile .waypoints-actions) {
			width: 100%;
		}
		:global(html.mobile .waypoints-actions > button) {
			flex: 1 1 0;
			min-height: 2.25rem;
		}
	}
</style>

<script>
	// Machine-scoped global settings for a library package. Values saved here
	// seed new projects and future fresh installs without altering projects
	// that already have the rig installed.
	import { onMount } from "svelte";
	import { getModalStore, getToastStore, modeCurrent } from "@skeletonlabs/skeleton";
	import { RotateCcw } from "lucide-svelte";
	import { extensionLibrary } from "../../../stores/extensionLibraryStore.js";
	import { neutralVariant } from "../../launchpad/format.js";
	import { confirmModal } from "../../modals.js";
	import { isSuperseded, serviceErrorMessage } from "../../service/errors.js";
	import { toastDone, toastWarning } from "../../toasts.js";
	import { toastRefusal } from "../extensionText.js";
	import { declaredSettings } from "../settings.js";
	import SettingsForm from "../SettingsForm.svelte";
	import Section from "./Section.svelte";

	export let ext;

	const modalStore = getModalStore();
	const toastStore = getToastStore();

	$: declared = declaredSettings(ext);
	$: state = $extensionLibrary.librarySettings[ext.packageId] ?? null;
	$: overrideCount = state ? Object.keys(state.overrides).length : 0;

	let loading = false;
	let loadError = "";
	let resettingAll = false;

	async function load() {
		if (!declared.length) return;
		loading = true;
		loadError = "";
		try {
			await extensionLibrary.loadSettings(ext.packageId);
		} catch (err) {
			if (!isSuperseded(err)) {
				loadError = serviceErrorMessage(err, "Couldn't read global settings");
			}
		} finally {
			loading = false;
		}
	}

	onMount(() => {
		load();
	});

	function handleWriteError(what, err) {
		if (err?.code === "rig_settings_changed") {
			toastWarning(toastStore, "Global settings changed elsewhere; refreshed");
			return;
		}
		toastRefusal(toastStore, what, err);
	}

	const save = (key, value) =>
		extensionLibrary.saveSetting(ext.packageId, key, value).catch((err) => handleWriteError("Not saved", err));

	const resetKey = (key) =>
		extensionLibrary.resetSetting(ext.packageId, key).catch((err) => handleWriteError("Not reset", err));

	function resetAll() {
		if (resettingAll || !state || overrideCount === 0) return;
		const { packageId, name } = ext;
		const expectedToken = state.settingsToken;
		modalStore.trigger(
			confirmModal({
				title: `Reset all global settings for ${name}?`,
				body: "New projects and future installs will use package defaults. Existing projects keep their own settings.",
				buttonTextConfirm: "Reset all",
				response: async (ok) => {
					if (!ok) return;
					resettingAll = true;
					try {
						await extensionLibrary.resetAllSettings(packageId, { expectedToken });
						toastDone(toastStore, `Reset global settings for ${name}`);
					} catch (err) {
						handleWriteError("Not reset", err);
					} finally {
						resettingAll = false;
					}
				},
			}),
		);
	}
</script>

{#if declared.length}
	<Section title="Global settings">
		<p class="mb-3 break-words text-2xs text-dim-60" data-testid="library-settings-note">
			Applied once to new projects and future installs. Existing projects keep their own settings.
		</p>
		{#if state}
			<SettingsForm {declared} values={state.settings} overrides={state.overrides} onChange={save} onReset={resetKey} />
			<div class="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-surface-500/20 pt-3">
				<span class="text-2xs text-dim-60 tabular-nums" aria-live="polite" data-testid="library-overrides-count">
					{#if overrideCount === 0}
						Using package defaults
					{:else}
						{overrideCount} global {overrideCount === 1 ? "override" : "overrides"}
					{/if}
				</span>
				<button
					type="button"
					class="btn btn-sm {neutralVariant($modeCurrent)}"
					data-testid="reset-all-library-settings"
					disabled={resettingAll || overrideCount === 0}
					on:click={resetAll}
				>
					<span class="btn-content"><RotateCcw size={13} class="mr-1" aria-hidden="true" />{resettingAll ? "Resetting…" : "Reset all to defaults"}</span>
				</button>
			</div>
		{:else if loading}
			<p class="text-2xs text-dim-60" role="status">Loading…</p>
		{:else if loadError}
			<div class="flex flex-wrap items-center gap-2 text-xs" role="alert">
				<p class="text-dim-60">{loadError}</p>
				<button type="button" class="btn btn-sm {neutralVariant($modeCurrent)}" on:click={load}>Retry</button>
			</div>
		{/if}
	</Section>
{/if}

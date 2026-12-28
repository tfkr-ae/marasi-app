<script>
	// The approval prompt, registered as ApproveExtension and opened by
	// approval.js: what an extension that waits can do, before any of its
	// code loads. meta: { ext }, the extension with its details.
	//
	// Approving names the version shown here. If another one has taken its
	// place, nothing is approved and the prompt shows that one and asks again.
	// Closing it any way is Not now: the extension goes on waiting. It closes
	// by itself once the extension no longer waits (another client approved
	// or removed it, or the project was left).
	//
	// The settings are saved with the approval, and the API keys typed here
	// just before it, so that the extension starts with them.
	//
	// With meta.kept, `ext` is a library package that isn't installed yet: the
	// project keeps data of removed copies, and Marasi gives it back only as
	// it installs, so the choice comes first (approval.js).
	import { onDestroy } from "svelte";
	import { getModalStore, getToastStore, modeCurrent } from "@skeletonlabs/skeleton";
	import { X } from "lucide-svelte";
	import { extensionLibrary } from "../../stores/extensionLibraryStore.js";
	import { extensionsStore } from "../../stores/extensionsStore.js";
	import { neutralVariant, primaryVariant } from "../launchpad/format.js";
	import { phoneWidth } from "../platform.js";
	import { approveShown, postpone, toastOutcome } from "./approval.js";
	import { toastRefusal } from "./extensionText.js";
	import KeptChoice from "./KeptChoice.svelte";
	import KeyField from "./KeyField.svelte";
	import PermissionList from "./PermissionList.svelte";
	import { declaredSettings, missingKeys, nonDefault, reviewedSettings } from "./settings.js";
	import SettingsForm from "./SettingsForm.svelte";
	import Section from "./sections/Section.svelte";

	/** Skeleton passes its modal's parent props; unused. */
	export const parent = undefined;

	const modalStore = getModalStore();
	const toastStore = getToastStore();
	const ownModal = $modalStore[0];
	const app = { store: extensionsStore, library: extensionLibrary, modalStore, toastStore };
	let { ext, kept = [], project } = ownModal.meta;
	// The removed copy to restore, null to start fresh.
	let restore = kept[0]?.id ?? null;
	let mounted = true;
	onDestroy(() => {
		mounted = false;
		if (kept.length && !busy) postpone(app, { ext, kept, project }, restore);
	});
	const close = () => mounted && modalStore.update((queue) => queue.filter((m) => m !== ownModal));

	let busy = false;
	// Whether the version shown took the place of the one first shown.
	let changed = false;

	// The form. `keys` holds the API keys typed here, by key.
	let values = {};
	let keys = {};
	const reset = (extension) => {
		values = { ...extension.settings };
		keys = {};
	};
	// Another version, or another copy's settings: the form starts again.
	function show(extension) {
		ext = extension;
		reset(ext);
	}
	// The settings a copy brings back are its own; the keys are for every copy.
	function choose(id) {
		const typed = keys;
		restore = id;
		show({ ...ext, settings: kept.find((copy) => copy.id === id)?.settings ?? ownModal.meta.ext.settings });
		keys = typed;
	}
	if (kept.length) choose(restore);
	else reset(ext);
	$: declared = declaredSettings(ext);
	$: missing = missingKeys(ext);

	$: waits = kept.length
		? $extensionsStore.project?.path === project && !$extensionsStore.installed.some((e) => e.packageId === ext.packageId)
		: $extensionsStore.waiting.some((e) => e.id === ext.id);
	$: if (!waits && !busy) closeDone();
	function closeDone() {
		// There is nothing left to put off.
		kept = [];
		close();
	}

	// It is in the project now, and reviewed like any other that waits.
	// What was typed stays, for another try when it isn't approved.
	function installed(extension) {
		kept = [];
		changed = extension.digest !== ext.digest;
		if (changed) show(extension);
		else ext = extension;
	}

	async function approve() {
		// A field takes what was typed once it is left, and a tap on a button
		// doesn't always leave it.
		if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
		busy = true;
		try {
			// Before the install: a fresh copy of an approved version starts with it.
			for (const { key } of missing) {
				if (!keys[key]) continue;
				if (kept.length) await extensionLibrary.saveKey(ext.packageId, key, keys[key]);
				else await extensionsStore.saveKey(ext.id, key, keys[key]);
			}
			const settings = reviewedSettings(declared, ext.settings, values);
			const { approved, extension } = await approveShown(app, { ext, kept, project }, restore, { settings, onInstalled: installed });
			if (approved || extension.status !== "untrusted") {
				close();
				toastOutcome(toastStore, extension, "approved");
			} else {
				show(extension);
				changed = true;
			}
		} catch (err) {
			toastRefusal(toastStore, "Not approved", err);
		} finally {
			busy = false;
		}
	}
	$: button = $phoneWidth ? "h-10 flex-1" : "";
</script>

<div
	class="card w-modal flex max-h-[85vh] flex-col bg-surface-50 text-surface-900-50-token shadow-xl dark:bg-surface-800"
	role="dialog"
	aria-label="Approve {ext.name}"
	data-testid="approve-extension"
>
	<header class="flex flex-none items-start justify-between gap-2 border-b border-surface-500/30 p-4">
		<div class="min-w-0">
			<h2 class="break-words text-base font-bold">Approve {ext.name} {ext.version}?</h2>
			<p class="truncate font-mono text-2xs opacity-60">{ext.packageId}</p>
		</div>
		<button type="button" class="flex-none" aria-label="Close" on:click={close}><X size={16} aria-hidden="true" /></button>
	</header>
	<!-- One Section each, in the order they are reviewed. -->
	<div class="min-h-0 flex-1 space-y-5 overflow-auto p-4">
		{#if changed}
			<p class="bg-warning-500/20 px-3 py-2 text-xs font-semibold" role="status">Extension changed</p>
		{/if}
		<Section title="What it can do">
			<PermissionList permissions={ext.permissions} replaced={ext.replacedPermissions} />
		</Section>
		{#if kept.length}<KeptChoice {kept} {restore} disabled={busy} onChoose={choose} />{/if}
		{#if declared.length}
			<Section title="Settings">
				{#if Object.keys(nonDefault(declared, ext.settings)).length}<p class="mb-2 text-xs opacity-60">Saved in this project</p>{/if}
				<SettingsForm {declared} {values} saved={ext.settings} onChange={(key, value) => (values = { ...values, [key]: value })} />
			</Section>
		{/if}
		{#if missing.length}
			<Section title="API keys">
				<div class="space-y-3 text-xs">
					{#each missing as spec (spec.key)}<KeyField {spec} bind:value={keys[spec.key]} />{/each}
				</div>
			</Section>
		{/if}
	</div>
	<footer class="flex flex-none justify-end gap-2 border-t border-surface-500/30 p-4">
		<button type="button" class="btn btn-sm {neutralVariant($modeCurrent)} {button}" on:click={close}>Not now</button>
		<button type="button" class="btn btn-sm {primaryVariant($modeCurrent)} {button}" disabled={busy} on:click={approve}>{ext.enabled ? "Approve and start" : "Approve"}</button>
	</footer>
</div>

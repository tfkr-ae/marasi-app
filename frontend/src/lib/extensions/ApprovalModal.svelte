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
	import { onDestroy } from "svelte";
	import { getModalStore, getToastStore, modeCurrent } from "@skeletonlabs/skeleton";
	import { X } from "lucide-svelte";
	import { extensionsStore } from "../../stores/extensionsStore.js";
	import { neutralVariant, primaryVariant } from "../launchpad/format.js";
	import { phoneWidth } from "../platform.js";
	import { toastOutcome } from "./approval.js";
	import { toastRefusal } from "./extensionText.js";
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
	let { ext } = ownModal.meta;
	let mounted = true;
	onDestroy(() => (mounted = false));
	const close = () => mounted && modalStore.update((queue) => queue.filter((m) => m !== ownModal));

	let busy = false;
	// Whether the version shown took the place of the one first shown.
	let changed = false;

	// The form, built again from another version that took its place. `keys`
	// holds the API keys typed here, by key.
	let values;
	let keys;
	const reset = (extension) => {
		values = { ...extension.settings };
		keys = {};
	};
	$: reset(ext);
	$: declared = declaredSettings(ext);
	$: missing = missingKeys(ext);

	$: waits = $extensionsStore.waiting.some((e) => e.id === ext.id);
	$: if (!waits && !busy) close();

	async function approve() {
		// A field takes what was typed once it is left, and a tap on a button
		// doesn't always leave it.
		if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
		busy = true;
		try {
			for (const { key } of missing) if (keys[key]) await extensionsStore.saveKey(ext.id, key, keys[key]);
			const { approved, extension } = await extensionsStore.approve(ext.id, ext.digest, { settings: reviewedSettings(declared, ext.settings, values) });
			if (approved || extension.status !== "untrusted") {
				close();
				toastOutcome(toastStore, extension, "approved");
			} else {
				ext = extension;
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

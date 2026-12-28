<script>
	// The approval prompt, registered as ApproveExtension and opened by
	// approval.js: what an extension that waits can do, before any of its
	// code loads. `meta` is approval.js's: an extension with its details, or a
	// package that isn't installed yet with the removed copies whose saved
	// data it can take over. What it does is in approvalPrompt.js.
	//
	// Not now, X, Escape and a click beside it all leave the extension
	// waiting. None of them works while an approval is under way, so that it
	// never ends unseen.
	import { onDestroy, onMount } from "svelte";
	import { get } from "svelte/store";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { X } from "lucide-svelte";
	import { neutralVariant, primaryVariant } from "../launchpad/format.js";
	import { interceptModalEscape } from "../overlayIsolation.js";
	import { mobile, phoneWidth } from "../platform.js";
	import { interfacesAllowed } from "../../stores/interfacesAllowedStore.js";
	import { extensionsApp } from "./app.js";
	import { createApprovalPrompt } from "./approvalPrompt.js";
	import { STARTS_WITH_PROJECT } from "./extensionText.js";
	import { openableInterface } from "./interface/manifest.js";
	import KeyField from "./KeyField.svelte";
	import PermissionList from "./PermissionList.svelte";
	import SavedDataChoice from "./SavedDataChoice.svelte";
	import { declaredSettings, missingKeys, nonDefault } from "./settings.js";
	import SettingsForm from "./SettingsForm.svelte";
	import Section from "./sections/Section.svelte";

	/** Skeleton passes its modal's parent props; unused. */
	export const parent = undefined;

	const app = extensionsApp();
	const { modalStore } = app;
	const ownModal = $modalStore[0];
	// Skeleton draws this again when another modal opens over it, so the
	// prompt lives as long as its modal is in the queue.
	const prompt = (ownModal.meta.prompt ??= createApprovalPrompt(app, ownModal.meta));
	$: ({ ext, copies, restore, values, keys, notice, busy } = $prompt);
	$: declared = declaredSettings(ext);
	$: missing = missingKeys(ext);
	// What the same approval covers (createInterfaceApprovals.js).
	$: opens = $interfacesAllowed ? openableInterface(ext.manifest) : null;
	// At once, not as Svelte next draws: a tap on the phone's navigation goes
	// through only when the modal it closes is gone.
	onDestroy(
		prompt.subscribe(({ done }) => {
			if (done) modalStore.update((queue) => queue.filter((m) => m !== ownModal));
		}),
	);

	function approve() {
		// A field takes what was typed once it is left, and a tap on a button
		// doesn't always leave it.
		if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
		prompt.approve();
	}

	// Skeleton closes a modal on any backdrop click; take the click over.
	function onBackdropPointer(event) {
		const { classList } = event.target;
		if (!classList?.contains("modal-backdrop") && !classList?.contains("modal-transition")) return;
		event.stopPropagation();
		if (event.type === "mousedown") prompt.close();
	}
	onMount(() => interceptModalEscape(prompt.close));
	onDestroy(() => {
		if (!get(modalStore).includes(ownModal)) prompt.leave();
	});
	$: button = $phoneWidth ? "h-10 flex-1" : "";
</script>

<svelte:window on:mousedown|capture={onBackdropPointer} on:mouseup|capture={onBackdropPointer} />

<div
	class="card w-modal flex max-h-[85vh] flex-col bg-surface-50 text-surface-900-50-token shadow-xl dark:bg-surface-800"
	role="dialog"
	aria-label="Approve {ext.name}"
	data-testid="approve-extension"
>
	<header class="flex flex-none items-start justify-between gap-2 border-b border-surface-500/30 p-4">
		<div class="min-w-0">
			<h2 class="break-words text-base font-bold">Approve {ext.name} {ext.version}?</h2>
			<p class="break-all font-mono text-2xs leading-4 text-dim-60">{ext.packageId}</p>
		</div>
		<button type="button" class="flex-none disabled:cursor-not-allowed disabled:text-dim-50" aria-label="Close" disabled={busy} on:click={prompt.close}><X size={16} aria-hidden="true" /></button>
	</header>
	<!-- One Section each, in the order they are reviewed. -->
	<!-- Over a keyboard with little room left, the whole sheet scrolls. -->
	<div class="{$mobile ? "min-h-[8rem]" : "min-h-0"} flex-1 space-y-5 overflow-auto overscroll-contain p-4">
		{#if notice}
			<p class="bg-warning-500/20 px-3 py-2 text-xs font-semibold" role="status">{notice}</p>
		{/if}
		<Section level={3} title="What it can do">
			<PermissionList permissions={ext.permissions} replaced={ext.replacedPermissions} opens={Boolean(opens)} />
		</Section>
		{#if opens}
			<Section level={3} title="Interface">
				<ul class="space-y-1 text-xs">
					<li>Approved on this device too</li>
					{#if opens.background}<li>{STARTS_WITH_PROJECT}</li>{/if}
				</ul>
			</Section>
		{/if}
		{#if copies.length}<SavedDataChoice {copies} {restore} disabled={busy} onChoose={prompt.choose} />{/if}
		{#if declared.length}
			<Section level={3} title="Settings">
				{#if Object.keys(nonDefault(declared, ext.settings)).length}<p class="mb-2 text-xs text-dim-60">From saved data</p>{/if}
				<SettingsForm {declared} {values} saved={ext.settings} onChange={prompt.setValue} />
			</Section>
		{/if}
		{#if missing.length}
			<Section level={3} title="API keys">
				<div class="space-y-3 text-xs">
					{#each missing as spec (spec.key)}<KeyField {spec} value={keys[spec.key] ?? ""} onInput={(value) => prompt.setKey(spec.key, value)} />{/each}
				</div>
			</Section>
		{/if}
	</div>
	<footer class="flex flex-none justify-end gap-2 border-t border-surface-500/30 p-4">
		<button type="button" class="btn btn-sm {neutralVariant($modeCurrent)} {button}" disabled={busy} on:click={prompt.notNow}>Not now</button>
		<button type="button" class="btn btn-sm {primaryVariant($modeCurrent)} {button}" disabled={busy} on:click={approve}>{ext.enabled ? "Approve and start" : "Approve"}</button>
	</footer>
</div>

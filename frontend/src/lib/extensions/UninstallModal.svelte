<script>
	// Uninstall, registered as UninstallExtension. With saved data it asks
	// what happens to it: Keep, the default, or Delete.
	import { onDestroy } from "svelte";
	import { getModalStore, getToastStore, modeCurrent } from "@skeletonlabs/skeleton";
	import { X } from "lucide-svelte";
	import { extensionsStore } from "../../stores/extensionsStore.js";
	import { neutralVariant, primaryVariant } from "../launchpad/format.js";
	import { phoneWidth } from "../platform.js";
	import { toastDone } from "../toasts.js";
	import { savedText, toastRefusal } from "./extensionText.js";

	/** Skeleton passes its modal's parent props; unused. */
	export const parent = undefined;

	const modalStore = getModalStore();
	const toastStore = getToastStore();
	const ownModal = $modalStore[0];
	const { ext } = ownModal.meta;
	let mounted = true;
	onDestroy(() => (mounted = false));
	const close = () => mounted && modalStore.update((queue) => queue.filter((m) => m !== ownModal));

	// null until read, when the choice shows without the amount.
	$: saved = $extensionsStore.selected?.id === ext.id ? $extensionsStore.selected.saved : null;
	$: hasData = !saved || savedText(saved) !== "";
	let keep = true;
	let busy = false;

	async function uninstall() {
		busy = true;
		const deleteData = hasData && !keep;
		try {
			await extensionsStore.uninstall(ext.id, { deleteData });
			close();
			toastDone(toastStore, `${ext.name} uninstalled`);
		} catch (err) {
			close();
			toastRefusal(toastStore, "Not uninstalled", err);
		} finally {
			busy = false;
		}
	}
	$: button = $phoneWidth ? "h-10 flex-1" : "";
</script>

<div
	class="card w-modal-slim space-y-3 bg-surface-50 p-4 text-surface-900-50-token shadow-xl dark:bg-surface-800"
	role="dialog"
	aria-label="Uninstall {ext.name}"
	data-testid="uninstall-extension"
>
	<header class="flex items-start justify-between gap-2">
		<h2 class="min-w-0 break-words text-base font-bold">Uninstall {ext.name}?</h2>
		<button type="button" class="flex-none" aria-label="Close" on:click={close}><X size={16} aria-hidden="true" /></button>
	</header>
	<p class="text-xs">{ext.libraryVersion ? "Stays in your library" : "Not in your library"}</p>
	{#if hasData}
		<div class="space-y-1 text-xs" role="radiogroup" aria-label="Saved data">
			<label class="flex items-center gap-2 py-1">
				<input type="radio" class="radio" name="saved-data" value={true} bind:group={keep} />Keep saved data
				{#if saved}<span class="text-dim-60">{savedText(saved)}</span>{/if}
			</label>
			<label class="flex items-center gap-2 py-1">
				<input type="radio" class="radio" name="saved-data" value={false} bind:group={keep} />Delete saved data
				<span class="text-dim-60">Can't be undone</span>
			</label>
		</div>
	{/if}
	<footer class="flex justify-end gap-2">
		<button type="button" class="btn btn-sm {neutralVariant($modeCurrent)} {button}" on:click={close}>Cancel</button>
		<button type="button" class="btn btn-sm {primaryVariant($modeCurrent)} {button}" disabled={busy} on:click={uninstall}>Uninstall</button>
	</footer>
</div>

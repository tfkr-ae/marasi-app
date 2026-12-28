<script>
	// The saved data one removed copy left in the project, and Delete. In the dock it
	// says whose it is.
	import { getModalStore, getToastStore, modeCurrent } from "@skeletonlabs/skeleton";
	import { extensionLibrary } from "../../stores/extensionLibraryStore.js";
	import { neutralVariant } from "../launchpad/format.js";
	import { confirmModal } from "../modals.js";
	import { toastDone } from "../toasts.js";
	import { savedText, toastRefusal } from "./extensionText.js";
	import { copyDay } from "./savedData.js";

	/** One of extensionLibrary's `copies`. */
	export let copy;
	export let named = false;

	const modalStore = getModalStore();
	const toastStore = getToastStore();
	let busy = false;

	function remove() {
		modalStore.trigger(
			confirmModal({
				title: `Delete the saved data of ${copy.name}?`,
				body: "Can't be undone",
				buttonTextConfirm: "Delete",
				response: async (ok) => {
					if (!ok) return;
					busy = true;
					try {
						await extensionLibrary.deleteSaved(copy.id);
						toastDone(toastStore, "Saved data deleted");
					} catch (err) {
						toastRefusal(toastStore, "Not deleted", err);
					} finally {
						busy = false;
					}
				},
			}),
		);
	}
</script>

<li class="flex min-h-[2.5rem] items-center gap-3 py-1.5" data-testid="saved-data">
	<span class="min-w-0 flex-1">
		{#if named}<span class="block truncate font-semibold" title={copy.packageId}>{copy.name}</span>{/if}
		<span class="block whitespace-normal break-words {named ? 'text-dim-60' : ''}">{savedText(copy.saved)}, from {copyDay(copy.updatedAt)}</span>
	</span>
	<button type="button" class="btn btn-sm flex-none {neutralVariant($modeCurrent)}" aria-label="Delete the saved data of {copy.name}" disabled={busy} on:click={remove}>Delete</button>
</li>

<script>
	// Delete for a tool document that has Artifacts: "Delete drawing?
	// Attached to <records>." with an unchecked "Also remove from them".
	// Unticked, the Artifacts stay on their records. Opened by
	// documentPrompts.deleteDocument.
	import { onDestroy } from "svelte";
	import { getModalStore, getToastStore, modeCurrent } from "@skeletonlabs/skeleton";
	import { neutralVariant, primaryVariant } from "../launchpad/format.js";
	import { artifactRecords } from "./documentArtifacts.js";
	import { toastDocumentError } from "./documentResolution.js";
	import { documentArtifacts, recordTitle } from "./toolItems.js";

	/** A toolDocuments collection. */
	export let documents;
	export let docId;
	export let noun = "drawing";
	/** Skeleton passes its modal's parent props; unused. */
	export const parent = undefined;

	const modalStore = getModalStore();
	const toastStore = getToastStore();
	const ownModal = $modalStore[0];
	let mounted = true;
	onDestroy(() => {
		mounted = false;
	});
	const close = () => {
		if (!mounted || !ownModal) return;
		modalStore.update((queue) => queue.filter((m) => m !== ownModal));
	};
	let alsoRemove = false;
	let busy = false;

	$: doc = documents.find ? documents.find(docId, $documents) : $documents.items.find((d) => d.id === docId || d.clientKey === docId);
	$: records = doc ? artifactRecords(doc, recordTitle) : [];

	async function confirm() {
		if (!doc || busy) return;
		busy = true;
		const project = documents.bind();
		const target = doc;
		let stage = "detach";
		try {
			if (alsoRemove) await documentArtifacts.detachAll(target);
			stage = "delete";
			if (project.live()) await documents.remove(target.id);
			close();
		} catch (err) {
			const label = stage === "detach" ? "Couldn't remove the Artifacts" : `Couldn't delete the ${noun}`;
			toastDocumentError(toastStore, label, err, noun);
		} finally {
			busy = false;
		}
	}
</script>

{#if $modalStore[0] && doc}
	<div class="card w-modal-slim space-y-3 bg-surface-50 p-4 shadow-xl dark:bg-surface-800" data-testid="delete-document">
		<header class="text-base font-bold">Delete {noun}?</header>
		<p class="text-xs">Attached to {records.join(", ")}.</p>
		<label class="flex items-center gap-2 text-xs">
			<input type="checkbox" class="checkbox" data-testid="delete-also-remove" bind:checked={alsoRemove} />
			Also remove from {records.length === 1 ? "it" : "them"}
		</label>
		<div class="flex justify-end gap-2">
			<button type="button" class="btn btn-sm {neutralVariant($modeCurrent)}" on:click={close}>Cancel</button>
			<button type="button" class="btn btn-sm {primaryVariant($modeCurrent)}" data-testid="delete-confirm" disabled={busy} on:click={confirm}
				>Delete</button
			>
		</div>
	</div>
{/if}

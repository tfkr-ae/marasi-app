<script>
	// A pair's note, read when the pair changes and edited in place through
	// the Ledger drawer's note editor (DrawerNote: saves itself a moment
	// after typing stops, and on leaving the pair). The Launchpad, the
	// Armory drawer and the Logbook's linked requests show it in place of
	// the response. `status` and `hasNote` bind out for the Note tab's dot.
	import { onDestroy } from "svelte";
	import DrawerNote from "../ledger/DrawerNote.svelte";
	import { sameID } from "../ledger/pairs.js";
	import { createRetryableRead } from "../reconnectRead.js";
	import { service } from "../service/index.js";
	import { ledgerStore } from "../../stores/ledgerStore";

	/** The pair's ID; null when no pair is picked. */
	export let id = null;
	/** The note's save state: "saved", "unsaved", "saving" or "failed". */
	export let status = "saved";
	/** Whether the pair has a note, as read and then as typed. */
	export let hasNote = false;
	/** Shown when no pair is picked. */
	export let empty = "No request selected.";
	/** The key the note's find panel remembers its query under (editorFindMemory.js). */
	export let findKey = undefined;

	// The note as read: undefined while it loads, null when the read failed.
	// A transient read failure retries once on reconnect without clobbering
	// an already-loaded or unsaved note.
	const noteRead = createRetryableRead({
		read: (target) => ledgerStore.getNote(String(target)),
		onReconnect: (fn) => service.on("stream.open", fn),
		canRetry: () => status === "saved",
		onError: (error) => console.error("Reading the note failed:", error),
	});
	onDestroy(noteRead.destroy);

	let loadedFor = null;
	let hasLoadedFor = false;
	$: if (!hasLoadedFor || (id == null ? loadedFor != null : !sameID(loadedFor, id))) {
		hasLoadedFor = true;
		loadedFor = id;
		status = "saved";
		hasNote = false;
		noteRead.sync(id);
	}
	$: text = $noteRead.value;
	let lastLoaded = undefined;
	$: if (text !== lastLoaded) {
		lastLoaded = text;
		hasNote = Boolean(text);
	}

	const message = "p-3 text-2xs opacity-50";
</script>

<div class="pair-note flex h-full min-h-0 flex-col" data-status={status}>
	{#if id == null}
		<p class={message}>{empty}</p>
	{:else if text === undefined}
		<p class={message}>Loading…</p>
	{:else if text === null}
		<p class="{message} text-error-500">Couldn't read the note.</p>
	{:else}
		{#key id}
			<DrawerNote
				id={String(id)}
				{findKey}
				{text}
				save={ledgerStore.saveNote}
				on:edit={(event) => (hasNote = event.detail.text.length > 0)}
				on:status={(event) => (status = event.detail)}
			/>
		{/key}
	{/if}
</div>

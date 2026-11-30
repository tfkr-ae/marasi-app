<script>
	// Response | Note tabs for a pane bar: which of the two shows in the
	// response's place. The Note tab carries the note's dot (noteIndicator):
	// grey when the pair has one, amber while unsaved, red when saving failed.
	import { createEventDispatcher } from "svelte";
	import { noteIndicator } from "../ledger/drawerPresentation.js";

	/** "response" or "note". */
	export let active = "response";
	export let hasNote = false;
	export let noteStatus = "saved";

	// `change` (the picked tab's id) lets a parent that keeps the pane
	// elsewhere follow; `active` binds too.
	const dispatch = createEventDispatcher();
	function pick(id) {
		active = id;
		dispatch("change", id);
	}

	$: note = noteIndicator(noteStatus, hasNote);
	$: tabs = [
		{ id: "response", label: "Response", title: "Response", dot: "" },
		{ id: "note", label: "Note", title: note.title, dot: note.dot },
	];
</script>

<div class="response-note-switch flex min-w-0 items-stretch self-stretch" role="tablist" aria-label="Response or note">
	{#each tabs as tab (tab.id)}
		<button
			type="button"
			role="tab"
			aria-selected={active === tab.id}
			data-pane={tab.id}
			data-status={tab.id === "note" ? noteStatus : null}
			class="inline-flex flex-none items-center gap-1 px-2 text-3xs font-semibold uppercase tracking-wider {active === tab.id
				? 'bg-primary-500/20 text-primary-500'
				: 'opacity-50 hover:bg-primary-500/10 hover:opacity-90'}"
			title={tab.title}
			on:click={() => pick(tab.id)}
		>
			<span>{tab.label}</span>
			{#if tab.dot}<span class="h-1.5 w-1.5 flex-none rounded-full {tab.dot}" aria-hidden="true"></span>{/if}
		</button>
	{/each}
</div>

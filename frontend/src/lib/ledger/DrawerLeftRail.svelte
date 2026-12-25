<script>
	// The Ledger drawer's left edge: a collapsed icon rail for pane & editor
	// view toggles (Note, Metadata, Hide noisy headers) that expands via the
	// command strip's left corner toggle into the details column (pair facts,
	// highlight swatches, note preview, linked records, and Hide noisy headers).
	import { createEventDispatcher } from "svelte";
	import { getToastStore } from "@skeletonlabs/skeleton";
	import { Braces, EyeOff, StickyNote } from "lucide-svelte";
	import { hiddenHeadersEnabled, toggleHiddenHeaders } from "../../stores/hiddenHeadersStore.js";
	import { menuDispatcher } from "../keybindings/app.js";
	import { toastError } from "../toasts.js";
	import DrawerDetailsContent from "./DrawerDetailsContent.svelte";
	import { DRAWER_CONTEXT, noteIndicator, shortcutTooltip } from "./drawerPresentation.js";

	/** The focused pair's table row. */
	export let pair;
	/** Whether the details column shows instead of the collapsed rail. */
	export let expanded = false;
	/** A swipe moving the column on a wide touch screen: styles from
	    dockSwipe.js's overlayStyles ({ panel }). */
	export let pullStyles = null;
	/** Whether the column draws over the editors (a wide touch screen), the
	    rail staying in its place beneath it, instead of beside them. */
	export let overlay = false;
	/** The highlight palette, [{ number, label, color }]. */
	export let palette = [];
	/** The pair's note: undefined while it loads, null when reading failed. */
	export let note = undefined;
	/** The open note's save state: "saved", "unsaved", "saving" or "failed". */
	export let noteStatus = "saved";
	/** The findings and test cases that list the pair. */
	export let findings = [];
	export let testCases = [];
	/** The Ledger query's marks (DrawerEditorPane's `match`), for the linked records. */
	export let match = null;
	/** "note" or "metadata" while one shows in place of the response. */
	export let pane = null;
	export let timing = "";

	const dispatch = createEventDispatcher();
	const toastStore = getToastStore();

	$: keymap = $menuDispatcher;
	$: hasNote = note != null ? note.length > 0 : pair.Metadata?.has_note == 1;
	$: noteInfo = noteIndicator(noteStatus, hasNote);

	const togglePane = (which) => dispatch("pane", pane === which ? null : which);

	const railButton = "flex h-7 w-8 flex-none items-center justify-center hover:bg-surface-200-700-token";
	const divider = "my-1 w-5 flex-none border-t border-surface-300-600-token";
</script>

{#if overlay || !expanded || pullStyles}
	<nav
		class="ledger-drawer-rail ledger-drawer-left-rail flex w-9 flex-none flex-col items-center border-r border-surface-300-600-token bg-surface-50 py-1 dark:bg-surface-900"
		aria-label="Panes and view"
	>
		<button
			type="button"
			class="ledger-drawer-note-toggle relative {railButton} {pane === 'note'
				? 'bg-surface-200-700-token text-primary-500'
				: ''}"
			title={shortcutTooltip(noteInfo.title, `${DRAWER_CONTEXT}.view-note`, keymap)}
			aria-label="Note"
			data-status={noteStatus}
			aria-pressed={pane === "note"}
			on:click={() => togglePane("note")}
		>
			<StickyNote size={14} />
			{#if noteInfo.dot}
				<span class="absolute right-1.5 top-1 h-1.5 w-1.5 rounded-full {noteInfo.dot}"></span>
			{/if}
		</button>
		<button
			type="button"
			class="{railButton} {pane === 'metadata' ? 'bg-surface-200-700-token text-primary-500' : ''}"
			title={shortcutTooltip("Metadata", `${DRAWER_CONTEXT}.view-metadata`, keymap)}
			aria-label="Metadata"
			aria-pressed={pane === "metadata"}
			on:click={() => togglePane("metadata")}
		>
			<Braces size={14} />
		</button>
		<div class={divider} aria-hidden="true"></div>
		<button
			type="button"
			class="ledger-drawer-hide-headers relative {railButton} {$hiddenHeadersEnabled ? 'text-primary-500' : ''}"
			title={shortcutTooltip("Hide noisy headers", "global.toggle-hidden-headers", keymap)}
			aria-label="Hide noisy headers"
			aria-pressed={$hiddenHeadersEnabled}
			on:click={() =>
				toggleHiddenHeaders().catch((error) =>
					toastError(toastStore, "Failed to save hidden headers setting", error),
				)}
		>
			<EyeOff size={14} />
		</button>
	</nav>
{/if}
{#if expanded || pullStyles}
	<aside
		style={pullStyles?.panel ?? ""}
		class="ledger-drawer-column ledger-drawer-left-column {overlay
			? 'ledger-drawer-overlay-column absolute inset-y-0 left-0 z-30 shadow-xl'
			: ''} flex w-56 flex-none flex-col overflow-y-auto border-r border-surface-300-600-token bg-surface-50 text-2xs dark:bg-surface-900"
		aria-label="Request details"
	>
		<DrawerDetailsContent
			{pair}
			{timing}
			{palette}
			{note}
			{noteStatus}
			noteActive={pane === "note"}
			{findings}
			{testCases}
			{match}
			on:highlight
			on:openNote={() => dispatch("pane", "note")}
		/>
	</aside>
{/if}

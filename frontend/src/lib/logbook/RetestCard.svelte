<script>
	// One finding retest card: chronological #N, status badge, formatted
	// tested_at timestamp, inline edit/delete controls, offline-safe rendered
	// Markdown note (with click-to-edit prose and inline artifact:<id>
	// rendering), and its own linked request/response pairs section.
	import { tick } from "svelte";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { Pencil, Trash2 } from "lucide-svelte";
	import { neutralVariant, primaryVariant } from "../launchpad/format.js";
	import { serviceErrorMessage } from "../service/errors.js";
	import MarkdownView from "./MarkdownView.svelte";
	import { INTERACTIVE_TEXT_TARGET, clickEdits } from "./recordPlaces.js";
	import { RETEST_BADGE } from "./retestColors.js";
	import { formatRetestTimestamp } from "./retestForm.js";
	import RetestForm from "./RetestForm.svelte";
	import RetestRequests from "./RetestRequests.svelte";

	export let store;
	export let finding;
	export let retest;
	/** 1-based chronological index. */
	export let index = 1;
	export let width = 1200;

	let editing = false;
	let confirmDelete = false;
	let deleting = false;
	let deleteError = null;
	let selectionAtPress = "";
	let deleteBtnEl;
	let cancelDeleteBtnEl;

	$: primary = primaryVariant($modeCurrent);
	$: neutral = neutralVariant($modeCurrent);
	$: timestamp = formatRetestTimestamp(retest?.TestedAt);
	$: hasNote = !!retest?.Note?.trim();
	$: deleteErrorText = deleteError ? serviceErrorMessage(deleteError, "Couldn't delete retest") : "";

	function startConfirmDelete() {
		confirmDelete = true;
		deleteError = null;
		tick().then(() => cancelDeleteBtnEl?.focus());
	}

	function cancelConfirmDelete() {
		confirmDelete = false;
		deleteError = null;
		tick().then(() => deleteBtnEl?.focus());
	}

	const selected = () => window.getSelection?.()?.toString() ?? "";

	function onNoteClick(event) {
		const onInteractive = !!event.target?.closest?.(INTERACTIVE_TEXT_TARGET);
		if (clickEdits({ selection: selected(), selectionAtPress, onInteractive })) {
			confirmDelete = false;
			deleteError = null;
			editing = true;
		}
	}

	async function handleDelete() {
		if (deleting) return;
		deleting = true;
		deleteError = null;
		const result = await store.deleteRetest(finding.ID, retest.ID);
		deleting = false;
		if (!result.ok && result.error) {
			deleteError = result.error;
		}
	}
</script>

<article class="logbook-retest-card border border-surface-500/30 bg-surface-50/70 dark:bg-surface-900/40" data-retest-card={retest.ID}>
	<header class="flex flex-wrap items-center gap-2 border-b border-surface-500/20 px-3 py-1.5">
		<span class="font-mono text-2xs font-bold tabular-nums text-dim-60" data-retest-number={index}>#{index}</span>
		<span
			class="badge px-1.5 py-0.5 text-3xs font-semibold {RETEST_BADGE[retest.Status] ?? 'variant-soft'}"
			data-retest-status-badge={retest.Status}>{retest.Status}</span
		>
		{#if timestamp}
			<time class="font-mono text-2xs tabular-nums text-dim-70" datetime={retest.TestedAt} title={retest.TestedAt} data-retest-time
				>{timestamp}</time
			>
		{/if}
		<span class="flex-1"></span>

		{#if confirmDelete}
			<span class="flex flex-wrap items-center gap-1.5 text-2xs">
				{#if deleteErrorText}
					<span class="break-words text-error-500" role="alert">{deleteErrorText}</span>
				{:else}
					<span class="font-medium text-dim-80">Delete?</span>
				{/if}
				<button
					bind:this={cancelDeleteBtnEl}
					type="button"
					class="btn btn-sm h-6 px-2 py-0 text-2xs {neutral}"
					data-retest-delete-cancel
					disabled={deleting}
					on:click={cancelConfirmDelete}>Cancel</button
				>
				<button
					type="button"
					class="btn btn-sm h-6 px-2 py-0 text-2xs {primary}"
					data-retest-delete-confirm
					disabled={deleting}
					on:click={handleDelete}>{deleting ? "Deleting…" : "Delete"}</button
				>
			</span>
		{:else if !editing}
			<div class="flex items-center gap-1">
				<button
					type="button"
					class="btn btn-sm h-6 px-1.5 py-0 text-2xs {primary}"
					title="Edit retest"
					aria-label="Edit retest"
					data-retest-edit={retest.ID}
					on:click={() => (editing = true)}><Pencil size={12} aria-hidden="true" /></button
				>
				<button
					bind:this={deleteBtnEl}
					type="button"
					class="btn btn-sm h-6 px-1.5 py-0 text-2xs {primary}"
					title="Delete retest"
					aria-label="Delete retest"
					data-retest-delete={retest.ID}
					on:click={startConfirmDelete}><Trash2 size={12} aria-hidden="true" /></button
				>
			</div>
		{/if}
	</header>

	{#if editing}
		<div class="p-3">
			<RetestForm {store} {finding} {retest} onDone={() => (editing = false)} onCancel={() => (editing = false)} />
		</div>
	{:else}
		<!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
		<div
			class="cursor-text px-3 py-2.5 hover:bg-surface-500/5"
			title="Click to edit retest"
			data-retest-note={retest.ID}
			on:mousedown={() => (selectionAtPress = selected())}
			on:click={onNoteClick}
		>
			{#if hasNote}
				<MarkdownView text={retest.Note} artifacts={finding.Artifacts ?? []} {store} />
			{:else}
				<p class="text-xs text-dim-50">No note — click to add</p>
			{/if}
		</div>
	{/if}

	<div class="border-t border-surface-500/20">
		<RetestRequests {store} findingId={finding.ID} {retest} {index} {width} />
	</div>
</article>

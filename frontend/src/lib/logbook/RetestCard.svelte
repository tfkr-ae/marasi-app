<script>
	// One finding retest card: chronological #N, status badge, formatted
	// tested_at timestamp, inline edit/delete controls, offline-safe rendered
	// Markdown note (with click-to-edit prose and inline artifact:<id>
	// rendering), and its own linked request/response pairs section. On
	// desktop (`collapsible`), cards start collapsed so the tester gets a
	// quick glance at all retests and expands the one they need; on mobile
	// (`collapsible={false}`) the secondary ribbon above switches cards.
	import { tick } from "svelte";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { ChevronDown, ChevronRight, Link2, Pencil, Trash2 } from "lucide-svelte";
	import { neutralVariant, primaryVariant } from "../launchpad/format.js";
	import { serviceErrorMessage } from "../service/errors.js";
	import MarkdownView from "./MarkdownView.svelte";
	import { INTERACTIVE_TEXT_TARGET, clickEdits } from "./recordPlaces.js";
	import { RETEST_BADGE } from "./retestColors.js";
	import { formatRetestTimestamp, retestNoteSnippet } from "./retestForm.js";
	import RetestForm from "./RetestForm.svelte";
	import RetestRequests from "./RetestRequests.svelte";

	export let store;
	export let finding;
	export let retest;
	/** 1-based chronological index. */
	export let index = 1;
	export let width = 1200;
	/** Whether the card folds open/closed (desktop) or stays open inside a phone ribbon pane. */
	export let collapsible = true;
	/** Controlled expanded state when `collapsible` is true. */
	export let expanded = false;
	export let onToggle = () => {};
	export let onExpand = () => {};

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
	$: noteSnippet = retestNoteSnippet(retest?.Note);
	$: requestCount = (retest?.Requests ?? []).length;
	$: isOpen = !collapsible || expanded;
	$: deleteErrorText = deleteError ? serviceErrorMessage(deleteError, "Couldn't delete retest") : "";

	function startEdit() {
		confirmDelete = false;
		deleteError = null;
		if (collapsible && !expanded) onExpand();
		editing = true;
	}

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

<article
	class="logbook-retest-card border border-surface-500/30 bg-surface-50/70 dark:bg-surface-900/40"
	data-retest-card={retest.ID}
	data-retest-open={isOpen ? "true" : "false"}
>
	<header class="flex items-center gap-2 px-3 py-1.5 {isOpen ? 'border-b border-surface-500/20' : ''}">
		{#if collapsible}
			<button
				type="button"
				class="flex min-w-0 flex-1 items-center gap-2 py-0.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500"
				aria-expanded={expanded}
				data-retest-toggle={retest.ID}
				on:click={onToggle}
			>
				{#if expanded}
					<ChevronDown size={13} class="flex-none text-dim-60" aria-hidden="true" />
				{:else}
					<ChevronRight size={13} class="flex-none text-dim-60" aria-hidden="true" />
				{/if}
				<span class="flex-none font-mono text-2xs font-bold tabular-nums text-dim-60" data-retest-number={index}>#{index}</span>
				<span
					class="badge flex-none px-1.5 py-0.5 text-3xs font-semibold {RETEST_BADGE[retest.Status] ?? 'variant-soft'}"
					data-retest-status-badge={retest.Status}>{retest.Status}</span
				>
				{#if timestamp}
					<time class="flex-none font-mono text-2xs tabular-nums text-dim-70" datetime={retest.TestedAt} title={retest.TestedAt} data-retest-time
						>{timestamp}</time
					>
				{/if}
				{#if !expanded && noteSnippet}
					<span class="min-w-0 flex-1 truncate text-xs text-dim-60" data-retest-snippet>{noteSnippet}</span>
				{:else}
					<span class="flex-1"></span>
				{/if}
				{#if !expanded && requestCount > 0}
					<span
						class="inline-flex flex-none items-center gap-1 font-mono text-3xs tabular-nums text-dim-60"
						title="{requestCount} linked {requestCount === 1 ? 'request' : 'requests'}"
						data-retest-summary-requests
					>
						<Link2 size={11} aria-hidden="true" />{requestCount}
					</span>
				{/if}
			</button>
		{:else}
			<div class="flex min-w-0 flex-1 flex-wrap items-center gap-2">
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
			</div>
		{/if}

		{#if confirmDelete}
			<span class="flex flex-none flex-wrap items-center gap-1.5 text-2xs">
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
			<div class="flex flex-none items-center gap-1">
				<button
					type="button"
					class="btn btn-sm h-6 px-1.5 py-0 text-2xs {primary}"
					title="Edit retest"
					aria-label="Edit retest"
					data-retest-edit={retest.ID}
					on:click={startEdit}><Pencil size={12} aria-hidden="true" /></button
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

	{#if isOpen}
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
	{/if}
</article>

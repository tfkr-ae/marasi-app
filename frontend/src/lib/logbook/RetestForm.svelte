<script>
	// Inline create/edit form for a finding retest: verdict status picker
	// (Fixed | Partial | Vulnerable), editable local tested_at timestamp
	// converted to RFC 3339 UTC on save, and a direct CodeMirror 6 Markdown
	// editor with artifact:<id> autocomplete, Insert artifact picker, and
	// Write | Preview toggle.
	import { onMount, tick } from "svelte";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { Save } from "lucide-svelte";
	import { RETEST_STATUSES } from "../../stores/logbookStore.js";
	import { neutralVariant, primaryVariant } from "../launchpad/format.js";
	import MarkdownEditor from "./MarkdownEditor.svelte";
	import { consumeMarkdownEditorEscape } from "./markdownEditorEscape.js";
	import { RETEST_BADGE } from "./retestColors.js";
	import { fromLocalDateTimeInput, retestEditDirty, toLocalDateTimeInput } from "./retestForm.js";

	export let store;
	export let finding;
	/** Existing retest when editing, or null when creating a new retest. */
	export let retest = null;
	/** Sequence counter to distinguish fresh create forms for MarkdownEditor docId. */
	export let seq = 0;
	export let onDone = (_saved) => {};
	export let onCancel = () => {};

	const isEdit = !!retest;

	let formEl;
	let editor;
	let status = retest?.Status ?? "Fixed";
	let testedAtLocal = retest ? toLocalDateTimeInput(retest.TestedAt) : toLocalDateTimeInput(new Date());
	let note = retest?.Note ?? "";
	let saving = false;
	let error = null;

	$: primary = primaryVariant($modeCurrent);
	$: neutral = neutralVariant($modeCurrent);
	$: testedAtIso = fromLocalDateTimeInput(testedAtLocal);
	$: timestampInvalid = Boolean(testedAtLocal.trim() && !testedAtIso) || (isEdit && !testedAtIso);
	$: dirty = isEdit ? retestEditDirty(retest, { status, note, testedAtLocal }) : true;
	$: canSave = !saving && !timestampInvalid && (!isEdit || dirty);

	onMount(() => {
		tick().then(() => editor?.focus());
	});

	async function submit() {
		if (!canSave) return;
		saving = true;
		error = null;
		const fields = {
			Status: status,
			Note: note,
			...(testedAtIso ? { TestedAt: testedAtIso } : {}),
		};
		const result = isEdit
			? await store.updateRetest(finding.ID, retest.ID, fields)
			: await store.createRetest(finding.ID, fields);
		saving = false;
		if (result.ok) {
			onDone(result.retest);
		} else if (result.error) {
			error = result.error;
		}
	}

	function cancel() {
		if (saving) return;
		onCancel();
	}

	function onKeydown(event) {
		if (event.defaultPrevented) return;
		if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
			event.preventDefault();
			event.stopPropagation();
			submit();
		} else if (event.key === "Escape") {
			if (consumeMarkdownEditorEscape(formEl)) {
				event.preventDefault();
				event.stopPropagation();
				return;
			}
			event.preventDefault();
			event.stopPropagation();
			cancel();
		}
	}
</script>

<!-- svelte-ignore a11y-no-static-element-interactions -->
<div bind:this={formEl} class="logbook-retest-form space-y-2.5 text-xs" data-retest-form={isEdit ? retest.ID : "new"} on:keydown={onKeydown}>
	<div class="flex flex-wrap items-center gap-x-3 gap-y-2">
		<div class="inline-flex border border-surface-500/30 bg-surface-50 dark:bg-surface-900" role="radiogroup" aria-label="Retest status">
			{#each RETEST_STATUSES as option, i (option)}
				<button
					type="button"
					role="radio"
					aria-checked={status === option}
					data-retest-status={option}
					disabled={saving}
					class="h-7 px-2.5 text-2xs transition-colors {i ? 'border-l border-surface-500/30' : ''} {status === option
						? `font-bold ${RETEST_BADGE[option] ?? 'variant-soft'}`
						: 'font-medium text-dim-60 hover:bg-surface-500/10 hover:text-surface-900 dark:hover:text-surface-50'}"
					on:click={() => (status = option)}>{option}</button
				>
			{/each}
		</div>
		<label class="flex items-center gap-1.5 text-2xs">
			<span class="font-semibold text-dim-70">Tested at</span>
			<input
				type="datetime-local"
				class="logbook-retest-datetime input h-7 w-auto border border-surface-500/30 bg-surface-50 px-2 py-0 font-mono text-2xs tabular-nums dark:bg-surface-900"
				data-retest-tested-at
				bind:value={testedAtLocal}
				disabled={saving}
			/>
		</label>
	</div>

	<MarkdownEditor
		bind:this={editor}
		docId={isEdit ? `retest:edit:${retest.ID}` : `retest:new:${finding.ID}:${seq}`}
		value={note}
		artifacts={finding.Artifacts ?? []}
		{store}
		placeholder="What was verified and what happened"
		ariaLabel="Retest note"
		dataField="RetestNote"
		autoGrow
		saveOnModEnter
		leaveOnEscape
		readonly={saving}
		on:change={(e) => (note = e.detail)}
		on:save={submit}
		on:leave={cancel}
	/>

	<div class="flex items-center gap-2">
		<span class="min-w-0 flex-1 truncate text-2xs">
			{#if timestampInvalid}
				<span class="text-error-500" role="alert">Enter a valid tested date and time</span>
			{:else if error}
				<span class="text-error-500" role="alert" title={String(error)}>Not saved: {String(error)}</span>
			{/if}
		</span>
		<button type="button" class="btn btn-sm flex-none {neutral}" data-retest-cancel disabled={saving} on:click={cancel}>Cancel</button>
		<button type="button" class="btn btn-sm flex-none {primary}" data-retest-save disabled={!canSave} title="Save (⌘↵)" on:click={submit}>
			<Save size={13} class="mr-1" />{saving ? "Saving…" : isEdit ? "Save" : "Add retest"}
		</button>
	</div>
</div>

<style>
	:global(html.dark) .logbook-retest-datetime {
		color-scheme: dark;
	}
</style>

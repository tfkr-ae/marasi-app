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
	import { mobile } from "../platform.js";
	import { serviceErrorMessage } from "../service/errors.js";
	import MarkdownEditor from "./MarkdownEditor.svelte";
	import { consumeMarkdownEditorEscape } from "./markdownEditorEscape.js";
	import { RETEST_BADGE } from "./retestColors.js";
	import {
		buildRetestPayload,
		fromLocalDateTimeInput,
		retestChangedElsewhere,
		retestEditDirty,
		toLocalDateTimeInput,
	} from "./retestForm.js";

	export let store;
	export let finding;
	/** Existing retest when editing, or null when creating a new retest. */
	export let retest = null;
	/** Sequence counter to distinguish fresh create forms for MarkdownEditor docId. */
	export let seq = 0;
	export let onDone = (_saved) => {};
	export let onCancel = () => {};

	const isEdit = !!retest;
	const initialStatus = retest?.Status ?? "Fixed";
	const initialNote = retest?.Note ?? "";
	const initialTestedAtLocal = retest ? toLocalDateTimeInput(retest.TestedAt) : toLocalDateTimeInput(new Date());
	const initialSnapshot = { status: initialStatus, note: initialNote, testedAtLocal: initialTestedAtLocal };

	let formEl;
	let editor;
	let radioBtns = [];
	let status = initialStatus;
	let testedAtLocal = initialTestedAtLocal;
	let note = initialNote;
	let saving = false;
	let error = null;

	$: primary = primaryVariant($modeCurrent);
	$: neutral = neutralVariant($modeCurrent);
	$: testedAtIso = fromLocalDateTimeInput(testedAtLocal);
	$: timestampInvalid = Boolean(testedAtLocal.trim() && !testedAtIso) || (isEdit && Boolean(initialTestedAtLocal) && !testedAtIso);
	$: dirty = isEdit ? retestEditDirty(retest, { status, note, testedAtLocal }) : true;
	$: canSave = !saving && !timestampInvalid && (!isEdit || dirty);
	$: remoteChanged = isEdit && !saving && retestChangedElsewhere(initialSnapshot, retest);
	$: errorText = error ? serviceErrorMessage(error, "Couldn't save retest") : "";

	onMount(() => {
		if (!$mobile) tick().then(() => editor?.focus());
	});

	function onStatusKeydown(event, index) {
		if (saving) return;
		let next = null;
		if (event.key === "ArrowRight" || event.key === "ArrowDown") {
			next = (index + 1) % RETEST_STATUSES.length;
		} else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
			next = (index - 1 + RETEST_STATUSES.length) % RETEST_STATUSES.length;
		} else if (event.key === "Home") {
			next = 0;
		} else if (event.key === "End") {
			next = RETEST_STATUSES.length - 1;
		}
		if (next === null) return;
		event.preventDefault();
		status = RETEST_STATUSES[next];
		tick().then(() => radioBtns[next]?.focus());
	}

	async function submit() {
		if (!canSave) return;
		saving = true;
		error = null;
		const fields = buildRetestPayload({
			status,
			note,
			testedAtLocal,
			initialTestedAtLocal,
		});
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
					bind:this={radioBtns[i]}
					type="button"
					role="radio"
					aria-checked={status === option}
					tabindex={status === option ? 0 : -1}
					data-retest-status={option}
					disabled={saving}
					class="h-7 px-2.5 text-2xs transition-colors {i ? 'border-l border-surface-500/30' : ''} {status === option
						? `font-bold ${RETEST_BADGE[option] ?? 'variant-soft'}`
						: 'font-medium text-dim-60 hover:bg-surface-500/10 hover:text-surface-900 dark:hover:text-surface-50'}"
					on:click={() => (status = option)}
					on:keydown={(e) => onStatusKeydown(e, i)}>{option}</button
				>
			{/each}
		</div>
		<label class="flex items-center gap-1.5 text-2xs">
			<span class="font-semibold text-dim-70">Tested at</span>
			<input
				type="datetime-local"
				name="tested_at"
				autocomplete="off"
				aria-invalid={timestampInvalid || undefined}
				class="logbook-retest-datetime input h-7 w-auto border border-surface-500/30 px-2 py-0 font-mono text-2xs tabular-nums dark:bg-surface-900"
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
		placeholder="What was retested and what happened"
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

	<div class="flex flex-wrap items-center gap-2">
		<span class="min-w-0 flex-1 break-words text-2xs">
			{#if timestampInvalid}
				<span class="text-error-500" role="alert">Invalid date and time</span>
			{:else if errorText}
				<span class="text-error-500" role="alert">Not saved: {errorText}</span>
			{:else if remoteChanged}
				<span class="text-warning-800 dark:text-warning-500" data-remote-notice>Changed elsewhere. Save keeps yours.</span>
			{/if}
		</span>
		<button type="button" class="btn btn-sm flex-none {neutral}" data-retest-cancel disabled={saving} on:click={cancel}>Cancel</button>
		<button type="button" class="btn btn-sm flex-none {primary}" data-retest-save disabled={!canSave} title="Save (⌘↵)" on:click={submit}>
			<Save size={13} class="mr-1" aria-hidden="true" />{saving ? "Saving…" : isEdit ? "Save" : "Add retest"}
		</button>
	</div>
</div>

<style>
	:global(html.dark) .logbook-retest-datetime {
		color-scheme: dark;
	}
</style>

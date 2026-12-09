<script>
	// One field or chip item filled in place, over the Logbook store's
	// inline fix: text with ⌘↵ to save, the CVSS picker, a test case pick
	// or a category. Nothing is written until Save; Cancel drops it. Esc in
	// a field goes Back, which asks first when there is input. Linked
	// requests have their own popover (LinkRequestsPopover.svelte).
	import { createEventDispatcher, tick } from "svelte";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { Save } from "lucide-svelte";
	import { isDirty } from "../../stores/logbookStore.js";
	import { neutralVariant, primaryVariant } from "../launchpad/format.js";
	import CVSSCalculator from "../components/CVSSCalculator.svelte";
	import TestCasePicker from "./TestCasePicker.svelte";

	export let store;
	export let fix;
	export let testCases = [];

	const dispatch = createEventDispatcher();
	const TEXTS = {
		WriteUp: "What is wrong, where, and how to reproduce it",
		TreatmentPlan: "How to fix it",
		Note: "What you tried and what happened",
	};

	let box;
	$: primary = primaryVariant($modeCurrent);
	$: neutral = neutralVariant($modeCurrent);
	$: draft = fix.draft;
	$: dirty = isDirty(fix);
	$: categories = [...new Set(testCases.map((t) => t.Category?.trim()).filter(Boolean))].sort();

	// Add or edit focuses the field; arriving on an item does not.
	let focusedSeq = null;
	$: if (box && fix.focus && fix.seq !== focusedSeq) {
		focusedSeq = fix.seq;
		tick().then(() => box?.querySelector("textarea, input:not([disabled]), button[aria-pressed]")?.focus());
	}

	const save = () => dirty && !fix.saving && dispatch("save");

	// A text field as tall as its text, growing as the researcher types.
	function grow(node) {
		const fit = () => {
			node.style.height = "auto";
			node.style.height = `${node.scrollHeight + 2}px`;
		};
		requestAnimationFrame(fit);
		return { update: () => requestAnimationFrame(fit) };
	}

	function onKeydown(event) {
		const field = event.target?.closest?.("input, textarea");
		if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
			event.preventDefault();
			save();
		} else if (event.key === "Escape" && field) {
			event.preventDefault();
			event.stopPropagation();
			dispatch("leave");
		}
	}
</script>

<!-- svelte-ignore a11y-no-static-element-interactions -->
<div bind:this={box} class="logbook-fix space-y-2 px-3 pb-3 pt-1" data-fix={fix.item} on:keydown={onKeydown}>
	{#if TEXTS[fix.item]}
		<textarea
			class="textarea w-full resize-none border-0 text-xs leading-relaxed"
			rows="3"
			use:grow={draft[fix.item]}
			placeholder={TEXTS[fix.item]}
			value={draft[fix.item] ?? ""}
			on:input={(e) => store.updateFix({ [fix.item]: e.currentTarget.value })}
		></textarea>
	{:else if fix.item === "Category"}
		<input
			class="input h-8 border-0 py-1 text-xs"
			list="logbook-fix-categories"
			placeholder="e.g. Access Control"
			value={draft.Category ?? ""}
			on:input={(e) => store.updateFix({ Category: e.currentTarget.value })}
			on:keydown={(e) => e.key === "Enter" && (e.preventDefault(), save())}
		/>
		<datalist id="logbook-fix-categories">{#each categories as category}<option value={category} />{/each}</datalist>
	{:else if fix.item === "CVSSVector"}
		<CVSSCalculator
			vector={draft.CVSSVector ?? ""}
			open
			on:change={(e) => store.updateFix({ CVSSVector: e.detail.vector, CVSSScore: e.detail.score ?? 0 })}
		/>
	{:else if fix.item === "TestCaseID"}
		<TestCasePicker flat value={draft.TestCaseID} {testCases} on:change={(e) => store.updateFix({ TestCaseID: e.detail })} />
	{/if}
	<div class="flex items-center gap-2">
		<span class="min-w-0 flex-1 truncate text-2xs">
			{#if fix.error}<span class="text-error-500" title={String(fix.error)}>Not saved: {String(fix.error)}</span>
			{:else if fix.remote === "changed"}<span class="text-warning-800 dark:text-warning-500" data-remote-notice>Changed elsewhere. Save keeps yours.</span>{/if}
		</span>
		<button type="button" class="btn btn-sm flex-none {neutral}" data-fix-cancel disabled={fix.saving} on:click={() => store.cancelFix()}>Cancel</button>
		<button type="button" class="btn btn-sm flex-none {primary}" data-fix-save disabled={!dirty || fix.saving} title="Save (⌘↵)" on:click={save}>
			<Save size={13} class="mr-1" />{fix.saving ? "Saving…" : "Save"}
		</button>
	</div>
</div>

<script>
	// One of the record's texts in its tab, read as prose at reading size.
	// Past `maxRem` it is cut with a fade and Show all (Show less folds it
	// back). A click on the text starts its inline fix in place, unless the
	// click ends a selection or lands on a button; missing text is a dashed
	// placeholder with Add. A text that isn't an inline fix item (a test
	// case's Description) is read-only here.
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { ChevronDown, ChevronUp } from "lucide-svelte";
	import { neutralVariant, primaryVariant } from "../launchpad/format.js";
	import InlineFix from "./InlineFix.svelte";
	import { clickEdits } from "./recordPlaces.js";

	export let store;
	/** The open inline fix when it is on this text, else null. */
	export let fix = null;
	export let testCases = [];
	/** The ITEMS key (or Description). */
	export let itemKey;
	export let label;
	export let text = "";
	/** Whether a click or Add starts its inline fix. */
	export let editable = true;
	/** Whether it is a required item that is missing. */
	export let required = false;
	/** Height before Show all, in rem; 0 shows it all (the phone). */
	export let maxRem = 14;
	export let onSave = () => {};
	export let onLeave = () => {};

	$: primary = primaryVariant($modeCurrent);
	$: neutral = neutralVariant($modeCurrent);
	$: filled = !!text?.trim();
	let open = false;
	let over = false;
	// Marks the text cut when it runs past the cap, at any width. A rem is
	// the root font size, which Text size (and a phone's own) scales.
	const remPx = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
	function cap(node, limit) {
		let rem = limit;
		const measure = () => (over = rem > 0 && node.scrollHeight > rem * remPx() + 2);
		const observer = new ResizeObserver(measure);
		observer.observe(node);
		measure();
		return {
			update(next) {
				rem = next;
				measure();
			},
			destroy: () => observer.disconnect(),
		};
	}

	const selected = () => window.getSelection?.()?.toString() ?? "";
	let selectionAtPress = "";
	function edit(event) {
		if (!editable) return;
		const onButton = !!event.target?.closest?.("button, a");
		if (clickEdits({ selection: selected(), selectionAtPress, onButton })) store.startFix(itemKey);
	}
</script>

{#if fix}
	<div class="logbook-text-fix -mx-3"><InlineFix {store} {fix} {testCases} on:save={onSave} on:leave={onLeave} /></div>
{:else if filled}
	<!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
	<div
		class="logbook-text relative -mx-2 px-2 py-1 {editable ? 'cursor-text hover:bg-surface-500/5' : ''}"
		title={editable ? `Click to edit the ${label.toLowerCase()}` : ""}
		data-text={itemKey}
		on:mousedown={() => (selectionAtPress = selected())}
		on:click={edit}
	>
		<div
			use:cap={maxRem}
			class="whitespace-pre-wrap break-words text-sm leading-relaxed {open || !maxRem ? '' : 'overflow-hidden'}"
			style={open || !maxRem ? "" : `max-height: ${maxRem}rem`}
		>{text}</div>
		{#if over && !open}
			<div class="logbook-text-fade pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-surface-50 dark:from-surface-900"></div>
		{/if}
	</div>
	{#if over}
		<button
			type="button"
			class="logbook-text-more btn btn-sm mt-1 gap-1 px-2.5 py-0.5 text-2xs {neutral}"
			aria-expanded={open}
			on:click={() => (open = !open)}
		>
			{#if open}<ChevronUp size={12} />Show less{:else}<ChevronDown size={12} />Show all{/if}
		</button>
	{/if}
{:else}
	<div class="logbook-text-empty flex items-center gap-3 border border-dashed border-surface-500/40 px-3 py-3" data-text={itemKey}>
		<p class="flex-1 text-xs {required ? 'text-warning-800 dark:text-warning-400' : 'opacity-50'}">
			{required ? `No ${label.toLowerCase()} yet` : `No ${label.toLowerCase()}`}
		</p>
		{#if editable}
			<button type="button" class="btn btn-sm px-2.5 py-0.5 text-2xs {primary}" data-fix-open={itemKey} on:click={() => store.startFix(itemKey)}>Add</button>
		{/if}
	</div>
{/if}

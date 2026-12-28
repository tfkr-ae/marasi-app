<script>
	// A switch that is saved as it is turned, and shows what is saved: a
	// refusal is toasted, and turns it back.
	import { getToastStore, SlideToggle } from "@skeletonlabs/skeleton";
	import { toastRefusal } from "./extensionText.js";

	/** Names the switch, and is written beside it with `labelled`. */
	export let label;
	export let labelled = false;
	export let value;
	/** Saves the new value; may return a promise. */
	export let onChange;
	/** What a refusal says didn't happen, given the new value. */
	export let refused = () => "Not changed";

	const toastStore = getToastStore();
	$: on = value;
	let saving = false;
	$: field = { name: label, label, size: "sm", active: "bg-success-500", disabled: saving };

	async function toggle() {
		const next = !value;
		saving = true;
		try {
			await onChange(next);
		} catch (err) {
			toastRefusal(toastStore, refused(next), err);
		} finally {
			saving = false;
			on = value;
		}
	}
</script>

<span class="save-switch">
	{#if labelled}
		<SlideToggle {...field} bind:checked={on} on:change={toggle}><span class="text-xs">{label}</span></SlideToggle>
	{:else}
		<SlideToggle {...field} bind:checked={on} on:change={toggle} />
	{/if}
</span>

<style>
	/* Skeleton's toggle is an inline block, so its line box pushes it off centre. */
	.save-switch,
	.save-switch :global(.slide-toggle),
	.save-switch :global(.slide-toggle-label) {
		display: flex;
		flex: none;
		align-items: center;
	}
</style>

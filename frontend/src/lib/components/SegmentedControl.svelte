<script>
	// A square choice of a few options side by side, in the look of the
	// response pane's Raw | Render (lib/render/ResponseModeToggle.svelte). The
	// frame has the height and the options fill it, so the picked one never
	// reaches past it.
	/** [{ value, label, title }] */
	export let options = [];
	export let value;
	/** What is chosen, for screen readers. */
	export let label;
	/** (value) => {}: another option was picked. The caller changes `value`. */
	export let onPick = () => {};
	/** "bar" in a pane's bar, "toolbar" beside h-8 buttons, "wide" to fill the width as a form field does. */
	export let size = "bar";

	const FRAME = { bar: "h-[1.375rem] flex-none", toolbar: "h-8 flex-none", wide: "h-9 w-full" };
	const OPTION = { bar: "px-1.5 text-3xs", toolbar: "px-2 text-2xs", wide: "min-w-0 flex-1 text-2xs" };
</script>

<div
	class="segmented segmented-{size} flex border border-surface-300-600-token bg-surface-50 dark:bg-surface-900 {FRAME[size]}"
	role="radiogroup"
	aria-label={label}
>
	{#each options as option, i (option.value)}
		<button
			type="button"
			role="radio"
			aria-checked={value === option.value}
			title={option.title}
			class="relative inline-flex h-full items-center justify-center whitespace-nowrap font-semibold uppercase tracking-wider {OPTION[size]} {i
				? 'border-l border-surface-300-600-token'
				: ''} {value === option.value ? 'bg-surface-200-700-token text-primary-500' : 'opacity-50 hover:opacity-90'}"
			on:click={() => value !== option.value && onPick(option.value)}>{option.label}</button
		>
	{/each}
</div>

<style>
	/* On a phone the options are wider, and a tap just above or below
	   counts too, without the bar growing. */
	@media (max-width: 40rem) {
		:global(html.mobile .segmented-bar) {
			position: relative;
			z-index: 1;
		}
		:global(html.mobile .segmented-bar > button) {
			padding-left: 0.75rem;
			padding-right: 0.75rem;
		}
		:global(html.mobile .segmented-bar > button)::after {
			content: "";
			position: absolute;
			inset: -0.5rem 0;
		}
	}
</style>

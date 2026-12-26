<script>
	import { Laptop, Server } from "lucide-svelte";

	export let kind;
	export let tone;
	export let pulse = false;
	export let indicator = null;
	export let updateTestId;
</script>

<span class="relative">
	{#if kind === "local"}<Laptop size="20" aria-hidden="true" />{:else}<Server size="20" aria-hidden="true" />{/if}
	<span
		class="absolute -right-1.5 -top-1 h-2.5 w-2.5 rounded-full ring-2 ring-surface-50 dark:ring-surface-800 {tone}"
		class:animate-pulse={pulse}
	></span>
	{#if indicator}
		<span
			class="absolute -left-1.5 -top-1 h-2 w-2 rounded-full bg-primary-500 ring-2 ring-surface-50 dark:ring-surface-800"
			data-testid={updateTestId}
			aria-hidden="true"
		></span>
	{/if}
</span>

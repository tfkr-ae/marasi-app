<script>
	// Compass's Test strip, styled like the Ledger drawer's command strip: a
	// TEST label, the URL field, a clear button and the verdict, a dot with
	// In scope or Out of scope. Nothing is sent to the URL; the scope store
	// asks the service (POST /scope/check). With scope switched off the dot
	// dims and "· scope off" follows. The deciding rule's highlight in the
	// table is the explanation, so there is no reason text.
	import { FlaskConical, Plus, X } from "lucide-svelte";

	/** The URL as typed. */
	export let url = "";
	/** {inScope, testedUrl, scopeEnabled}, or null for no verdict. */
	export let test = null;
	/** (url) => void, as the field changes. */
	export let onInput = () => {};
	/** (testedUrl) => void; until given, there is no Add rule… */
	export let onAddRule = null;

	const rule = "h-4 w-px flex-none bg-surface-300-600-token";

	let field;
	/** Focuses the URL field and selects its text (Test URL, ⌘T). */
	export function focus() {
		field?.focus();
		field?.select();
	}
</script>

<div class="flex h-9 flex-none items-center gap-2 border-b border-surface-300-600-token bg-surface-100 px-3 dark:bg-surface-800" data-testid="scope-test">
	<span class="flex flex-none items-center gap-1 text-3xs font-semibold uppercase tracking-wider opacity-80"><FlaskConical size={12} />Test</span>
	<div class={rule}></div>
	<input
		bind:this={field}
		class="h-7 w-[28rem] min-w-0 flex-shrink border-0 bg-transparent p-0 font-mono text-xs focus:ring-0"
		placeholder="Paste a URL to test it against the rules"
		aria-label="URL to test"
		spellcheck="false"
		autocomplete="off"
		value={url}
		on:input={(e) => onInput(e.currentTarget.value)}
	/>
	{#if url}
		<button type="button" class="flex-none text-dim-60 hover:text-dim-100" title="Clear" on:click={() => onInput("")}><X size={12} /></button>
	{/if}
	{#if test}
		<div class={rule}></div>
		<span class="flex flex-none items-center gap-1.5 text-xs font-semibold" data-testid="scope-verdict" title={test.testedUrl}>
			<span class="h-2 w-2 rounded-full {test.inScope ? 'bg-success-500' : 'bg-surface-400'} {test.scopeEnabled ? '' : 'opacity-40'}"></span>
			{test.inScope ? "In scope" : "Out of scope"}
			{#if !test.scopeEnabled}<span class="font-normal text-dim-60">· scope off</span>{/if}
		</span>
		{#if onAddRule}
			<span class="flex-1"></span>
			<button type="button" class="flex flex-none items-center gap-1 text-xs text-primary-500 hover:underline" on:click={() => onAddRule(test.testedUrl)}><Plus size={12} />Add rule…</button>
		{/if}
	{/if}
</div>

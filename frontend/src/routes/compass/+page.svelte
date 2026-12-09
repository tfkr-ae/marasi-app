<script>
	// Compass: the open project's scope rules, live from the scope store.
	// The toolbar's Filter rules… field narrows the table by pattern, note
	// or owner. The Test strip under it tests a URL against the rules and
	// marks the rule that decided in the table.
	import { Search, X } from "lucide-svelte";
	import MarasiMenu from "../../lib/components/MarasiMenu/MarasiMenu.svelte";
	import ScopeRulesTable from "../../lib/compass/ScopeRulesTable.svelte";
	import TestStrip from "../../lib/compass/TestStrip.svelte";
	import { scopeStore } from "../../stores/scopeStore.js";

	$: scope = $scopeStore;
</script>

<MarasiMenu paletteTier="page" pageName="Compass" />
<div class="flex h-full min-h-0 flex-col bg-surface-50 text-xs dark:bg-surface-900" data-testid="compass">
	<div class="relative flex min-h-11 flex-none items-stretch border-b border-surface-300-600-token">
		<div class="flex min-w-0 flex-1 items-center gap-2 pl-3 pr-2">
			<Search size={15} class="shrink-0 text-dim-70" />
			<input
				class="h-8 min-w-0 flex-1 border-0 bg-transparent p-0 text-sm focus:ring-0"
				placeholder="Filter rules…"
				aria-label="Filter rules"
				value={scope.filter}
				on:input={(e) => scopeStore.setFilter(e.currentTarget.value)}
			/>
			{#if scope.filter}
				<button type="button" class="flex-none text-dim-70 hover:text-dim-100" title="Clear" on:click={() => scopeStore.setFilter("")}><X size={14} /></button>
			{/if}
		</div>
	</div>

	<TestStrip url={scope.testUrl} test={scope.test} onInput={scopeStore.setTestUrl} />

	<div class="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
		<ScopeRulesTable sections={scope.sections} decidingId={scope.decidingId} />
	</div>
</div>

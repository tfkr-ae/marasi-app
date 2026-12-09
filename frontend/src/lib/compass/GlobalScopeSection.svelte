<script>
	// Settings › Scope: this machine's global scope rules, which every
	// project opened on the machine carries. The same table as Compass,
	// limited to one Global section with Reset built-ins; New rule and a
	// row's click open the rule modal on a global. Each row's On box is the
	// global's own on/off: whether a project's new copy starts on. The list
	// is read when the section opens and follows scope.globals.updated.
	import { getModalStore, getToastStore, modeCurrent } from "@skeletonlabs/skeleton";
	import { Plus } from "lucide-svelte";
	import { onMount } from "svelte";
	import { primaryVariant } from "../launchpad/format.js";
	import { toastError } from "../toasts.js";
	import { globalScopeStore } from "../../stores/scopeStore.js";
	import ResetBuiltins from "./ResetBuiltins.svelte";
	import ScopeRulesTable from "./ScopeRulesTable.svelte";

	const modalStore = getModalStore();
	const toastStore = getToastStore();

	let failed = false;
	onMount(() => {
		globalScopeStore.load().then(
			() => (failed = false),
			(err) => {
				failed = true;
				toastError(toastStore, "Failed to read the global scope rules", err);
			},
		);
	});

	$: sections = [{ key: "global", title: "Global", rules: $globalScopeStore.rules }];

	function openRule(rule) {
		modalStore.trigger({ type: "component", component: "CompassRule", meta: { rule, url: "", global: true } });
	}

	async function toggleRule(rule, enabled) {
		try {
			await globalScopeStore.setRuleEnabled(rule.id, enabled);
		} catch (err) {
			toastError(toastStore, `Failed to turn the rule ${enabled ? "on" : "off"}`, err);
			throw err;
		}
	}

	const toggleTitle = (rule) => (rule.enabled ? "On in a new project" : "Off in a new project");
</script>

<div class="space-y-3" data-testid="settings-scope">
	<div class="flex items-start gap-3">
		<div class="min-w-0 flex-1">
			<h3 class="text-sm font-bold">Scope</h3>
			<p class="text-xs opacity-70">Every project on this machine carries these rules. On or off is how a project's copy starts; after that, the project decides.</p>
		</div>
		<button
			type="button"
			class="btn btn-sm flex-none {primaryVariant($modeCurrent)}"
			disabled={!$globalScopeStore.loaded}
			data-testid="settings-scope-new-rule"
			on:click={() => openRule(null)}><Plus size={14} class="mr-1" />New rule</button
		>
	</div>
	{#if $globalScopeStore.loaded}
		<div class="border border-surface-300-600-token">
			<ScopeRulesTable {sections} folded={[]} onToggle={toggleRule} onOpen={openRule} {toggleTitle}>
				<svelte:fragment slot="section-actions" let:section>
					{#if section.key === "global"}<ResetBuiltins />{/if}
				</svelte:fragment>
			</ScopeRulesTable>
		</div>
	{:else if failed}
		<p class="text-xs opacity-60">Couldn't read the global scope rules.</p>
	{/if}
</div>

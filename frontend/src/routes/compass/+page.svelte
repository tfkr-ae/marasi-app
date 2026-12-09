<script>
	// Compass: the open project's scope rules, live from the scope store.
	// The toolbar's Filter rules… field narrows the table by pattern, note
	// or owner; its Scope on/off switch and Unmatched menu (the default
	// policy: what happens to a request no rule matches) lead it, and each
	// row's On box turns its rule on or off. While scope is off a line says
	// so and the rules dim; while unmatched requests are in scope, the
	// Include header says its rules have no effect and offers Make out of
	// scope. A refused
	// write shows a toast and the page stays on the service's state. The Test
	// strip under the toolbar tests a URL against the rules and marks the rule
	// that decided in the table. New rule, a row's click and the strip's Add
	// rule… open the rule modal (lib/compass/RuleModal.svelte). New Rule,
	// Filter Rules and Test URL are also the page's ⌘K actions (⌘N, ⌘F, ⌘T).
	// The Global section's Reset built-ins restores the shipped noise rules.
	// At phone width (phoneWidth) the toolbar takes two rows: Filter rules and
	// + Rule, then Scope and Unmatched as two equal cells.
	import { getModalStore, getToastStore, modeCurrent, SlideToggle } from "@skeletonlabs/skeleton";
	import { Check, FlaskConical, Plus, Search, X } from "lucide-svelte";
	import { primaryVariant } from "../../lib/launchpad/format.js";
	import { phoneWidth } from "../../lib/platform.js";
	import MarasiMenu from "../../lib/components/MarasiMenu/MarasiMenu.svelte";
	import { useMenuActions } from "../../lib/keybindings/app.js";
	import ResetBuiltins from "../../lib/compass/ResetBuiltins.svelte";
	import ScopeRulesTable from "../../lib/compass/ScopeRulesTable.svelte";
	import { policyLabel } from "../../lib/compass/scopeRules.js";
	import TestStrip from "../../lib/compass/TestStrip.svelte";
	import ToolbarMenu from "../../lib/ledger/ToolbarMenu.svelte";
	import { toastError } from "../../lib/toasts.js";
	import { scopeStore } from "../../stores/scopeStore.js";

	const toastStore = getToastStore();
	const modalStore = getModalStore();
	const POLICIES = ["in", "out"].map((policy) => [policy, policyLabel(policy)]);
	// The Unmatched badge is neutral, with the Test strip's verdict dot.
	const policyBadge = "badge flex items-center gap-1 bg-surface-200-700-token px-1.5 py-0 text-3xs text-surface-900-50-token";
	const policyDot = (policy) => (policy === "in" ? "bg-success-500" : "bg-surface-400");

	$: scope = $scopeStore;

	// The switch keeps its own state, so a refused write redraws it from the
	// service's.
	let switchDraws = 0;
	let policyOpen = false;

	async function switchScope() {
		try {
			await scopeStore.setEnabled(!scope.enabled);
		} catch (err) {
			switchDraws++;
			toastError(toastStore, "Failed to switch scope", err);
		}
	}

	async function setPolicy(policy) {
		policyOpen = false;
		try {
			await scopeStore.setDefaultPolicy(policy);
		} catch (err) {
			toastError(toastStore, "Failed to set the default policy", err);
		}
	}

	// New rule, a row's click and the Test strip's Add rule… all open the
	// rule modal; `url` fills its From URL. Add rule… passes the URL as typed,
	// not as the service tested it, which escapes a non-ASCII host. New
	// rule's modal closes on its own key (⌘N).
	function openRule(rule, url, toggleAction = undefined) {
		modalStore.trigger({ type: "component", component: "CompassRule", meta: { rule, url }, toggleAction });
	}

	let filterField;
	let testStrip;

	function newRule() {
		if (scope.loaded) openRule(null, "", "compass.new-rule");
	}

	function focusFilter() {
		filterField?.focus();
		filterField?.select();
	}

	const compassMenu = [
		{ actionId: "compass.new-rule", icon: Plus, handler: newRule },
		{ actionId: "compass.focus-filter", icon: Search, handler: focusFilter },
		{ actionId: "compass.focus-test", icon: FlaskConical, handler: () => testStrip?.focus() },
	];
	useMenuActions(compassMenu);

	async function toggleRule(rule, enabled) {
		try {
			await scopeStore.setRuleEnabled(rule.id, enabled);
		} catch (err) {
			toastError(toastStore, `Failed to turn the rule ${enabled ? "on" : "off"}`, err);
			throw err;
		}
	}
</script>

<MarasiMenu paletteTier="page" pageName="Compass" pageEntries={compassMenu} />
<!-- overflow-hidden: a toolbar panel sits a pixel past its menu's right edge. -->
<div class="flex h-full min-h-0 flex-col overflow-hidden bg-surface-50 text-xs dark:bg-surface-900" data-testid="compass">
	{#if $phoneWidth}
		<!-- Relative and above the page, so the app's phone rule for toolbar
		     panels opens the Unmatched menu full width under these rows. -->
		<div class="relative z-20 flex-none border-b border-surface-300-600-token">
			<div class="flex min-h-11 items-stretch border-b border-surface-300-600-token">
				<div class="flex min-w-0 flex-1 items-center gap-2 pl-3 pr-2">
					<Search size={16} class="shrink-0 text-dim-70" />
					<input
						bind:this={filterField}
						class="h-10 min-w-0 flex-1 border-0 bg-transparent p-0 text-sm focus:ring-0"
						placeholder="Filter rules…"
						aria-label="Filter rules"
						value={scope.filter}
						on:input={(e) => scopeStore.setFilter(e.currentTarget.value)}
					/>
					{#if scope.filter}
						<button type="button" class="flex-none p-1 text-dim-70" title="Clear" on:click={() => scopeStore.setFilter("")}><X size={16} /></button>
					{/if}
				</div>
				<div class="flex flex-none border-l border-surface-300-600-token">
					<button
						type="button"
						class="flex items-center gap-1.5 px-4 text-sm {primaryVariant($modeCurrent)}"
						disabled={!scope.loaded}
						data-testid="compass-new-rule"
						on:click={newRule}><Plus size={16} />Rule</button
					>
				</div>
			</div>
			<div class="grid min-h-11 grid-cols-2">
				<div class="flex min-w-0 items-center px-3" title="Off: everything is captured. The rules are kept." data-testid="compass-scope-switch">
					{#key switchDraws}
						<SlideToggle name="compassScope" size="sm" active="bg-success-500" checked={scope.enabled} disabled={!scope.loaded} on:change={switchScope}
							><span class="text-sm">Scope {scope.enabled ? "on" : "off"}</span></SlideToggle
						>
					{/key}
				</div>
				<ToolbarMenu
					id="compassPolicy"
					label="Unmatched"
					title={scope.enabled ? "What happens to a request no rule matches" : "Scope is off"}
					bind:open={policyOpen}
					disabled={!scope.loaded || !scope.enabled}
					widthClass="min-w-0"
					panelClass="w-56"
				>
					<span slot="badge" class={policyBadge}><span class="h-1.5 w-1.5 flex-none rounded-full {policyDot(scope.defaultPolicy)}"></span>{policyLabel(scope.defaultPolicy)}</span>
					<div class="flex flex-col py-1 text-xs" role="menu">
						{#each POLICIES as [policy, label]}
							<button type="button" role="menuitemradio" aria-checked={scope.defaultPolicy === policy} class="flex min-h-11 items-center gap-2 px-3 text-left text-sm hover:bg-surface-200-700-token" on:click={() => setPolicy(policy)}>
								<span class="w-4 flex-none">{#if scope.defaultPolicy === policy}<Check size={14} />{/if}</span>{label}
							</button>
						{/each}
					</div>
				</ToolbarMenu>
			</div>
		</div>
	{:else}
		<div class="relative flex min-h-11 flex-none items-stretch border-b border-surface-300-600-token">
			<!-- Fixed width, so Scope on and Scope off never move the Unmatched menu. -->
			<div class="flex w-36 flex-none items-center whitespace-nowrap px-3 text-sm" title="Off: everything is captured. The rules are kept." data-testid="compass-scope-switch">
				{#key switchDraws}
					<SlideToggle name="compassScope" size="sm" active="bg-success-500" checked={scope.enabled} disabled={!scope.loaded} on:change={switchScope}
						><span class="text-sm">Scope {scope.enabled ? "on" : "off"}</span></SlideToggle
					>
				{/key}
			</div>
			<ToolbarMenu
				id="compassPolicy"
				label="Unmatched"
				title={scope.enabled ? "What happens to a request no rule matches" : "Scope is off"}
				bind:open={policyOpen}
				disabled={!scope.loaded || !scope.enabled}
				widthClass="w-52 flex-none"
				panelClass="w-52"
			>
				<span slot="badge" class={policyBadge}><span class="h-1.5 w-1.5 flex-none rounded-full {policyDot(scope.defaultPolicy)}"></span>{policyLabel(scope.defaultPolicy)}</span>
				<div class="flex flex-col py-1 text-xs" role="menu">
					{#each POLICIES as [policy, label]}
						<button type="button" role="menuitemradio" aria-checked={scope.defaultPolicy === policy} class="flex items-center gap-2 px-3 py-1.5 text-left hover:bg-surface-200-700-token" on:click={() => setPolicy(policy)}>
							<span class="w-3 flex-none">{#if scope.defaultPolicy === policy}<Check size={12} />{/if}</span>{label}
						</button>
					{/each}
				</div>
			</ToolbarMenu>
			<div class="flex min-w-0 flex-1 items-center gap-2 border-l border-surface-300-600-token pl-3 pr-2">
				<Search size={15} class="shrink-0 text-dim-70" />
				<input
					bind:this={filterField}
					class="h-8 min-w-0 flex-1 border-0 bg-transparent p-0 text-sm focus:ring-0"
					placeholder="Filter rules…"
					aria-label="Filter rules"
					value={scope.filter}
					on:input={(e) => scopeStore.setFilter(e.currentTarget.value)}
				/>
				{#if scope.filter}
					<button type="button" class="flex-none text-dim-70" title="Clear" on:click={() => scopeStore.setFilter("")}><X size={14} /></button>
				{/if}
			</div>
			<div class="flex flex-none border-l border-surface-300-600-token">
				<button
					type="button"
					class="flex items-center gap-1.5 whitespace-nowrap px-4 text-sm {primaryVariant($modeCurrent)}"
					disabled={!scope.loaded}
					data-testid="compass-new-rule"
					on:click={newRule}><Plus size={15} />New rule</button
				>
			</div>
		</div>
	{/if}

	{#if scope.loaded && !scope.enabled}
		<p class="flex-none border-b border-surface-300-600-token px-3 py-1.5 text-dim-60" data-testid="compass-scope-off">Scope is off · everything is captured</p>
	{/if}

	<TestStrip bind:this={testStrip} url={scope.testUrl} test={scope.test} onInput={scopeStore.setTestUrl} onAddRule={() => openRule(null, scope.testUrl.trim())} />

	<div class="min-h-0 flex-1 overflow-y-auto overflow-x-hidden {scope.loaded && !scope.enabled ? 'opacity-50' : ''}">
		<ScopeRulesTable sections={scope.sections} decidingId={scope.decidingId} onToggle={toggleRule} onOpen={(rule) => openRule(rule, scope.testUrl)}>
			<svelte:fragment slot="section-actions" let:section>
				{#if section.key === "global"}<ResetBuiltins disabled={!scope.loaded} />{/if}
				{#if section.key === "include" && scope.includesIdle}
					<span class="flex min-w-0 items-center gap-1.5 font-normal" data-testid="compass-includes-idle">
						<span class="truncate text-warning-700 dark:text-warning-400" title="Unmatched requests are already in scope">{$phoneWidth ? "No effect" : "No effect: unmatched requests are in scope"}</span>
						<button type="button" class="flex-none whitespace-nowrap underline underline-offset-2 {$phoneWidth ? 'h-full px-1 text-2xs' : ''}" on:click|stopPropagation={() => setPolicy("out")}>Make out of scope</button>
					</span>
				{/if}
			</svelte:fragment>
		</ScopeRulesTable>
	</div>
</div>

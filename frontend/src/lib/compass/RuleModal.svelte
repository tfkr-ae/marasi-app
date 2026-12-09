<script>
	// Adds or edits one scope rule (registered as CompassRule), built like
	// UpstreamProxyModal. meta: { rule, url }: `rule` is a row of the scope
	// store (with its owner's `access`), or null for a new rule; `url` fills
	// From URL, whose buttons fill the patterns. The patterns go to the
	// service's dry-run check 300 ms after typing stops. A new rule's footer
	// has Exclude and Include, which add it as that action, and Enter in a
	// pattern box adds an include. An edited rule already has its action: it
	// shows as an Exclude/Include choice above the fields, and the footer's
	// Save (or Enter in a pattern box) saves it with the chosen one. With `global: true` (Settings ›
	// Scope) the rule is one of this machine's globals: saving and deleting
	// go to the globals store.
	import { getModalStore, getToastStore, modeCurrent } from "@skeletonlabs/skeleton";
	import { Check, Lock, Trash2, X } from "lucide-svelte";
	import { onDestroy } from "svelte";
	import { errorVariant, primaryVariant, successVariant } from "../launchpad/format.js";
	import { phoneWidth } from "../platform.js";
	import { toastError } from "../toasts.js";
	import { isSuperseded } from "../service/errors.js";
	import { fieldErrors, reloadsOn, ruleErrorText } from "../../stores/createScopeStore.js";
	import { globalScopeStore, scopeStore } from "../../stores/scopeStore.js";
	import PatternField from "./PatternField.svelte";
	import { readableRule, urlPresets } from "./scopeRules.js";

	export let parent;
	const modalStore = getModalStore();
	const toastStore = getToastStore();
	const CHECK_DELAY = 300;
	const ACTIONS = [
		["exclude", "Exclude"],
		["include", "Include"],
	];

	const meta = $modalStore[0]?.meta ?? {};
	const rule = meta.rule ?? null;
	const rules = meta.global ? globalScopeStore : scopeStore;
	const access = rule?.access ?? { edit: true, remove: false, locked: "", note: "" };
	const locked = !access.edit;
	// A new rule's Enter adds an include; an edited rule saves with the chosen action.
	const lead = rule?.action ?? "include";
	const editing = Boolean(rule) && !locked;

	let url = meta.url ?? "";
	let draft = { scheme: "", host: "", port: "", path: "", note: "", action: lead };
	if (rule) draft = { ...draft, scheme: rule.scheme, host: rule.host, port: rule.port, path: rule.path, note: rule.note };
	let preset = null;
	// A rule from a tested URL starts on its narrowest directory preset.
	if (!rule && url) {
		const start = urlPresets(url).find((p) => p.key === "path") ?? urlPresets(url)[0];
		if (start) choose(start);
	}

	let result = { valid: true, errors: {}, matches: null };
	let checking = false;
	let saving = false;
	let timer;
	let run = 0;

	// On a phone the modal is a full-screen sheet of the page's own white, so
	// the fields take the surface tint to stay visible.
	$: fill = $phoneWidth ? "bg-surface-200 dark:bg-surface-700" : "bg-white dark:bg-surface-700";
	$: field = `input ${$phoneWidth ? "h-10" : "h-8"} py-1 text-sm ${fill} border-0 ring-0 focus:border-0 focus:ring-0`;
	$: box = `${$phoneWidth ? "h-10" : "h-8"} ${fill}`;
	$: presets = locked ? [] : urlPresets(url);
	// Only the patterns and the URL are checked: typing a note sends nothing.
	$: checked = JSON.stringify([draft.scheme, draft.host, draft.port, draft.path, url]);
	$: if (!locked) schedule(checked);
	$: invalid = !result.valid;
	$: empty = !draft.scheme && !draft.host && !draft.port && !draft.path;
	$: blocked = locked || invalid || checking || empty || saving;
	$: why = empty ? "Set a host, path, scheme or port first" : checking ? "Checking the patterns…" : invalid ? "Fix the pattern first" : "";
	$: actionClass = (action) => (action === "include" ? successVariant($modeCurrent) : errorVariant($modeCurrent));

	function schedule() {
		checking = true;
		clearTimeout(timer);
		const thisRun = ++run;
		timer = setTimeout(async () => {
			try {
				const answer = await scopeStore.checkRule(draft, url);
				if (thisRun === run) result = answer;
			} catch {
				// A refused check judges nothing; saving still asks the service.
				if (thisRun === run) result = { valid: true, errors: {}, matches: null };
			} finally {
				if (thisRun === run) checking = false;
			}
		}, CHECK_DELAY);
	}
	onDestroy(() => clearTimeout(timer));

	function choose(p) {
		preset = p.key;
		draft = { ...draft, scheme: "", host: "", port: "", path: "", ...p.rule };
	}

	async function save(action) {
		if (blocked) return;
		saving = true;
		try {
			await rules.saveRule(rule, { ...draft, action });
			modalStore.close();
		} catch (err) {
			refused(err, "Failed to save the rule");
		} finally {
			saving = false;
		}
	}

	async function remove() {
		saving = true;
		try {
			await rules.deleteRule(rule);
			modalStore.close();
		} catch (err) {
			refused(err, "Failed to delete the rule");
		} finally {
			saving = false;
		}
	}

	// A refused pattern shows under its field. Anything else is an error
	// toast worded by ruleErrorText, and nothing for a call a connection
	// switch superseded. A rule that is gone, or whose owner forbids the
	// change, closes the modal too: the store has read the scope again.
	function refused(err, what) {
		if (isSuperseded(err)) return;
		const errors = fieldErrors(err);
		if (errors) {
			result = { valid: false, errors, matches: null };
			return;
		}
		const text = ruleErrorText(err);
		toastError(toastStore, text ? `${what}: ${text}` : what);
		if (reloadsOn(err)) modalStore.close();
	}

	const parts = [
		["host", "Host", "any host"],
		["port", "Port", "any"],
		["path", "Path", "any path"],
		["scheme", "Scheme", "any"],
	];
</script>

{#if $modalStore[0]}
	<!-- svelte-ignore a11y-no-static-element-interactions -->
	<div
		class="card w-modal space-y-3 rounded-0 bg-surface-50-800-token p-4 text-sm shadow-xl text-surface-900-50-token"
		data-testid="rule-modal"
		on:keydown={(event) => {
			if (event.key === "Escape") {
				event.stopImmediatePropagation();
				modalStore.close();
			}
		}}
	>
		<header class="flex items-center justify-between">
			<h2 class="text-base font-bold">{rule ? "Edit" : "New"}{meta.global ? " global" : ""} rule</h2>
			<button type="button" aria-label="Close" on:click={modalStore.close}><X size={16} /></button>
		</header>
		{#if access.locked}<p class="flex items-center gap-1.5 text-xs opacity-70" data-testid="rule-locked"><Lock size={12} class="flex-none" />{access.locked}</p>{/if}
		<!-- Only a pattern box's Enter saves (PatternField's onEnter); Enter in
		     From URL or Note submits nothing. -->
		<form class="space-y-3" on:submit|preventDefault>
			{#if editing}
				<div class="flex text-xs" role="radiogroup" aria-label="Action" data-testid="rule-action">
					{#each ACTIONS as [action, label] (action)}
						<button
							type="button"
							role="radio"
							aria-checked={draft.action === action}
							class="px-3 {$phoneWidth ? 'h-10 flex-1' : 'py-1'} {draft.action === action ? actionClass(action) : 'bg-surface-200 dark:bg-surface-700'}"
							on:click={() => (draft = { ...draft, action })}>{label}</button
						>
					{/each}
				</div>
			{/if}
			{#if !locked}
				<label class="block space-y-1">
					<span class="text-xs">From URL</span>
					<input class="{field} w-full font-mono" bind:value={url} on:input={() => (preset = null)} placeholder="https://api.acme.test/v1/orders" spellcheck="false" autocomplete="off" />
				</label>
				{#if presets.length}
					<div class="flex flex-wrap gap-1 text-xs" role="group" aria-label="Fill from the URL">
						{#each presets as p (p.key)}
							<button
								type="button"
								class="px-2 py-1 {preset === p.key ? primaryVariant($modeCurrent) : 'bg-surface-200 dark:bg-surface-700'}"
								aria-pressed={preset === p.key}
								title={readableRule({ scheme: "", host: "", port: "", path: "", ...p.rule }).text}
								on:click={() => choose(p)}>{p.label}</button
							>
						{/each}
					</div>
				{/if}
			{/if}
			<div class="grid grid-cols-[1fr_6rem] gap-x-3 gap-y-2">
				{#each parts as [key, label, hint] (key)}
					<div class="min-w-0 space-y-1">
						<span class="text-xs">{label}</span>
						<PatternField bind:value={draft[key]} error={result.errors[key] ?? null} {label} {hint} readonly={locked} boxClass={box} onEnter={() => save(editing ? draft.action : lead)} />
					</div>
				{/each}
			</div>
			<label class="block space-y-1">
				<span class="text-xs">Note</span>
				<input class="{field} w-full" bind:value={draft.note} disabled={locked} />
			</label>
			{#if !locked && url && !empty && !checking && result.valid && result.matches !== null}
				<p class="flex items-center gap-1.5 text-xs opacity-80" data-testid="rule-match">
					{#if result.matches}<Check size={13} class="flex-none text-success-500" />Matches{:else}<X size={13} class="flex-none opacity-60" />Doesn't match{/if}
					<span class="truncate font-mono text-2xs" title={result.testedUrl}>{url}</span>
				</p>
			{/if}
			{#if access.note}<p class="text-xs opacity-60">{access.note}</p>{/if}

			<footer class="modal-footer {parent.regionFooter}">
				{#if rule && access.remove}
					<button type="button" class="btn btn-sm mr-auto {parent.buttonNeutral}" disabled={saving} on:click={remove}><Trash2 size={13} class="mr-1" />Delete</button>
				{/if}
				<!-- Wrapped like Exclude and Include, so on a phone the three share
				     the row equally (a button's padding would count in its flex base). -->
				<span class="flex {$phoneWidth ? 'flex-1' : ''}">
					<button type="button" class="btn btn-sm {parent.buttonNeutral} {$phoneWidth ? 'h-10 flex-1' : ''}" on:click={modalStore.close}>{locked ? "Close" : "Cancel"}</button>
				</span>
				{#if editing}
					<span class="flex {$phoneWidth ? 'flex-1' : ''}" title={why}>
						<button type="button" class="btn btn-sm {primaryVariant($modeCurrent)} {$phoneWidth ? 'h-10 flex-1' : ''}" disabled={blocked} data-testid="rule-save" on:click={() => save(draft.action)}>Save</button>
					</span>
				{:else if !locked}
					{#each ACTIONS as [action, label] (action)}
						<span class="flex {$phoneWidth ? 'flex-1' : ''}" title={why || `Add as an ${action} rule`}>
							<button type="button" class="btn btn-sm {actionClass(action)} {$phoneWidth ? 'h-10 flex-1' : ''}" disabled={blocked} on:click={() => save(action)}>{label}</button>
						</span>
					{/each}
				{/if}
			</footer>
		</form>
	</div>
{/if}

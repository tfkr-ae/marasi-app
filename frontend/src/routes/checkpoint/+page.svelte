<script>
	// The Checkpoint page: the dock lists every intercepted item, grouped by
	// host; the workspace shows the selected item, or the rules behind its
	// Items | Rules switch. State lives in checkpointStore (see
	// stores/createCheckpointStore.js); this file wires the actions, the
	// confirmations, the toasts and the checkpoint.* shortcuts.
	import { onDestroy, onMount } from "svelte";
	import { projectData } from "../../stores/projectData.js";
	import { getModalStore, getToastStore, modeCurrent } from "@skeletonlabs/skeleton";
	import { ArrowLeft, ArrowRight, CornerDownRight, CornerLeftDown, EditIcon, Eye, FileCode, FilePenLine, Forward, ListChecks, ListX, PanelLeft, RotateCcw, SquarePlay, ToggleLeft, Waves } from "lucide-svelte";
	import MarasiMenu from "../../lib/components/MarasiMenu/MarasiMenu.svelte";
	import { checkpointView, useMenuActions } from "../../lib/keybindings/app.js";
	import { FACTORY_ACTIONS } from "../../lib/keybindings/catalog.js";
	import { checkpointItemContext as itemContext, checkpointRules, checkpointStore } from "../../stores/checkpointStore";
	import { launchpadStore } from "../../stores/launchpadStore";
	import { checkpointCode, checkpointCodeApplied, checkpointRulesState, interceptFlag } from "../../stores";
	import { RULES_READY, RULES_UNTRUSTED } from "../../stores/checkpointRules.js";
	import { serviceErrorMessage } from "../../lib/service/errors.js";
	import { primaryVariant, UNTITLED_LAUNCHPAD } from "../../lib/launchpad/format.js";
	import CheckpointDock from "../../lib/checkpoint/CheckpointDock.svelte";
	import ItemWorkspace from "../../lib/checkpoint/ItemWorkspace.svelte";
	import RulesEditor from "../../lib/checkpoint/RulesEditor.svelte";
	import { keyOf } from "../../lib/checkpoint/itemContext.js";
	import { paneToggleMenu } from "../../lib/paneToggleMenu.js";
	import { bulkTargets, dropTitle, filterGroups, groupByHost, offersInterceptResponse, summarize, treeOrder } from "../../lib/checkpoint/items.js";
	import { reportFailure, settleItem } from "../../lib/checkpoint/settle.js";

	import { showToast } from "../../lib/toasts.js";
	import { confirmModal } from "../../lib/modals.js";
	const toastStore = getToastStore();
	const modalStore = getModalStore();
	const store = checkpointStore;

	/** "item" or "rules": the workspace's Items | Rules switch. */
	let view = "item";
	// The checkpoint.item and checkpoint.rules contexts follow the open view.
	$: checkpointView.set(view);
	onDestroy(() => checkpointView.set("item"));
	onMount(() => {
		projectData.ensureLoaded("checkpointRules").catch((err) => console.error("Loading Checkpoint rules failed:", err));
	});
	$: if ($store.items.length > 0) projectData.ensureLoaded("launchpad").catch(() => {});
	let collapsed = new Set();
	let checkpointDock;
	let workspace;
	let rulesEditor;

	let now = Date.now();
	let clock = null;
	$: if ($store.items.length > 0 && !clock) {
		now = Date.now();
		clock = setInterval(() => (now = Date.now()), 1000);
	} else if ($store.items.length === 0 && clock) {
		clearInterval(clock);
		clock = null;
	}
	onDestroy(() => clearInterval(clock));

	// The layout loads $itemContext for every held item.
	$: state = $store;
	$: primary = primaryVariant($modeCurrent);
	$: rulesChanged = $checkpointCode !== $checkpointCodeApplied;
	$: rulesUntrusted = $checkpointRulesState.status === RULES_UNTRUSTED;
	// Why the Rules tab shows ●, or "".
	$: rulesMark = rulesUntrusted ? "Needs approval" : $checkpointRulesState.status !== RULES_READY ? "Not running" : rulesChanged ? "Not applied" : "";

	// The launchpad an item was launched from: a launch's id is its pair's id.
	function launchpadNameOf(id, lp) {
		const launch = lp.launchesById[id];
		if (!launch) return null;
		const launchpad = lp.launchpads.find((l) => l.ID === launch.LaunchpadID);
		return launchpad?.Name || UNTITLED_LAUNCHPAD;
	}

	function entryOf(item, contexts, lp) {
		const context = contexts[keyOf(item)];
		return {
			ID: item.ID,
			item,
			context,
			summary: summarize(item, item.text, context),
			launch: item.Type === "request" || item.Type === "response" ? launchpadNameOf(item.ID, lp) : null,
		};
	}

	// Labels come from the text as held, so an edit doesn't move an item.
	// Memoize on items/contexts/launches so typing in the Checkpoint or
	// Launchpad editors does not re-summarize and re-group all held items.
	let lastEntryDeps = null;
	let entries = [];
	$: {
		const items = state.items;
		const contexts = $itemContext;
		const launchesById = $launchpadStore.launchesById;
		const launchpads = $launchpadStore.launchpads;
		if (
			!lastEntryDeps ||
			lastEntryDeps.items !== items ||
			lastEntryDeps.contexts !== contexts ||
			lastEntryDeps.launchesById !== launchesById ||
			lastEntryDeps.launchpads !== launchpads
		) {
			lastEntryDeps = { items, contexts, launchesById, launchpads };
			entries = items.map((item) => entryOf(item, contexts, { launchesById, launchpads }));
		}
	}
	// The tree as the dock's search narrows it; ↑/↓ walk only what it shows.
	let find = "";
	$: groups = filterGroups(
		groupByHost(entries, (entry) => entry.summary.host),
		find,
	);
	$: selected = entries.find((entry) => entry.ID === state.selectedId) ?? null;
	$: index = selected ? entries.indexOf(selected) : -1;

	const toast = (message, kind) => showToast(toastStore, kind, message);
	const failed = (what, err) => reportFailure(what, err, toast);

	function copyURL(url) {
		navigator.clipboard
			.writeText(url)
			.then(() => toast("Copied URL", "neutral"))
			.catch((err) => failed("Copying the URL", err));
	}

	async function forward(id, options = {}) {
		workspace?.cancelPrettify();
		if (id) await settleItem("Forward", () => store.forward(id, options), toast);
	}

	async function drop(id) {
		if (id) await settleItem("Drop", () => store.drop(id), toast);
	}

	async function runBulk(kind, ids) {
		workspace?.cancelPrettify();
		try {
			const result = await store.bulk(kind, ids);
			toast(result.text, result.failed ? "warning" : "neutral");
		} catch (err) {
			failed(kind === "forward" ? "Forward" : "Drop", err);
		}
	}

	// Forward n doesn't ask; Drop n does. Both act on the ids at the click.
	function bulk(kind, ids) {
		const snapshot = [...ids];
		if (!snapshot.length) return;
		if (kind === "forward") return runBulk(kind, snapshot);
		modalStore.trigger(
			confirmModal({
				title: dropTitle(snapshot.length),
				body: "",
				buttonTextConfirm: "Drop",
				response: (ok) => ok && runBulk(kind, snapshot),
			}),
		);
	}

	async function toggleIntercept() {
		try {
			await store.toggleIntercept();
		} catch (err) {
			failed("Intercept all", err);
		}
	}

	async function toggleStreamIntercept() {
		try {
			await store.toggleStreamIntercept();
		} catch (err) {
			failed("Stream intercept", err);
		}
	}

	async function updateRules() {
		const code = $checkpointCode;
		try {
			await checkpointRules.apply(code);
			toast("Rules updated", "neutral");
		} catch (err) {
			// The Lua error stays up until it is read.
			if (err?.code === "lua_error") showToast(toastStore, "error", serviceErrorMessage(err, "Update rules failed"), { sticky: true });
			else failed("Update rules", err);
		}
	}

	async function approveRules() {
		try {
			if (!(await checkpointRules.approve())) toast("Rules changed, review them again", "warning");
			else if ($checkpointRulesState.status === RULES_READY) toast("Rules approved", "neutral");
		} catch (err) {
			failed("Approve rules", err);
		}
	}

	function showRules(focus = false) {
		view = "rules";
		if (focus) setTimeout(() => rulesEditor?.focusEditor(), 0);
	}

	function showItem(focus = false) {
		view = "item";
		if (focus) setTimeout(() => workspace?.focusEditor(), 0);
	}

	function stepItem(step) {
		const order = treeOrder(groups, collapsed);
		if (!order.length) return;
		const at = order.indexOf(state.selectedId);
		const next = order[Math.min(order.length - 1, Math.max(0, at < 0 ? 0 : at + step))];
		if (next && next !== state.selectedId) store.pick(next);
	}

	// ↑/↓ move the selection in the tree's on-screen order, outside editors,
	// fields and modals.
	function onKeydown(event) {
		if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
		if (event.metaKey || event.ctrlKey || event.altKey || $modalStore.length) return;
		if (event.target?.closest?.("input, textarea, select, [contenteditable], .cm-editor")) return;
		if (!treeOrder(groups, collapsed).length) return;
		event.preventDefault();
		stepItem(event.key === "ArrowDown" ? 1 : -1);
	}

	const checkpointMenu = [
		{
			actionId: "checkpoint.toggle-settings",
			icon: ToggleLeft,
			handler: () => (view === "rules" ? showItem() : showRules()),
		},
		{
			actionId: "checkpoint.toggle-sidebar",
			icon: PanelLeft,
			handler: () => checkpointDock?.toggle(),
		},
		{
			actionId: "checkpoint.edit-rules",
			icon: EditIcon,
			handler: () => showRules(true),
		},
		{
			actionId: "checkpoint.update-rules",
			icon: SquarePlay,
			handler: updateRules,
		},
		{
			actionId: "checkpoint.previous-item",
			icon: ArrowLeft,
			handler: () => stepItem(-1),
		},
		{
			actionId: "checkpoint.next-item",
			icon: ArrowRight,
			handler: () => stepItem(1),
		},
		{
			actionId: "checkpoint.edit-intercepted",
			icon: FilePenLine,
			handler: () => selected && showItem(true),
		},
		{
			actionId: "checkpoint.forward-intercepted",
			icon: Forward,
			handler: () => forward(state.selectedId),
		},
		{
			actionId: "checkpoint.drop-intercepted",
			icon: CornerLeftDown,
			handler: () => drop(state.selectedId),
		},
		{
			actionId: "checkpoint.revert-edit",
			icon: RotateCcw,
			handler: () => view === "item" && workspace?.revert(),
		},
		{
			actionId: "checkpoint.forward-intercept-response",
			icon: CornerDownRight,
			handler: () => offersInterceptResponse(selected?.item) && forward(selected.ID, { interceptResponse: true }),
		},
		{
			actionId: "checkpoint.toggle-stream-intercept",
			icon: Waves,
			handler: toggleStreamIntercept,
		},
		{
			actionId: "checkpoint.toggle-render",
			icon: Eye,
			handler: () => view === "item" && workspace?.toggleRender(),
		},
		...paneToggleMenu("checkpoint", { onPrettify: () => workspace?.togglePrettify(), onWrap: () => workspace?.toggleWrap(), prettifyOffered: () => Boolean(workspace?.prettifyOffered()) }),
		{
			actionId: "checkpoint.forward-picked",
			icon: ListChecks,
			handler: () => bulk("forward", bulkTargets($store)),
		},
		{
			actionId: "checkpoint.drop-picked",
			icon: ListX,
			handler: () => bulk("drop", bulkTargets($store)),
		},
	];
	useMenuActions(checkpointMenu);

	// ⌘K lists the page's actions and the open view's, so the one ⌘↩ or ⌘E
	// runs is the one it shows.
	const contextOf = new Map(FACTORY_ACTIONS.map((action) => [action.id, action.context]));
	$: menuEntries = checkpointMenu.filter((entry) => [`checkpoint`, `checkpoint.${view}`].includes(contextOf.get(entry.actionId)));

	// Reactive, so the tabs take the new variant when the theme changes.
	$: tab = (on) => `btn btn-sm gap-1 px-3 py-0.5 text-xs ${on ? primary : "variant-soft"}`;
</script>

<svelte:window on:keydown={onKeydown} />
<MarasiMenu paletteTier="page" pageName="Checkpoint" pageEntries={menuEntries} />

<div class="cp-page relative flex h-full min-h-0">
	<CheckpointDock bind:this={checkpointDock} {store} {groups} {now} bind:collapsed bind:find onBulk={bulk} onToggleIntercept={toggleIntercept} onToggleStreamIntercept={toggleStreamIntercept} />

	<div class="flex min-w-0 flex-1 flex-col">
		<!-- py-0.5 keeps this row as tall as the dock's header, so their borders line up. -->
		<div class="cp-switch flex items-center gap-1 border-b border-surface-500/30 bg-surface-50 px-3 py-0.5 text-xs dark:bg-surface-900" role="tablist">
			<button class={tab(view === "item")} role="tab" aria-selected={view === "item"} on:click={() => showItem()}>Items</button>
			<button class={tab(view === "rules")} role="tab" aria-selected={view === "rules"} on:click={() => showRules()}>
				<FileCode size={12} />Rules
				{#if rulesMark}<span class="text-warning-500" title={rulesMark}>●</span>{/if}
			</button>
		</div>
		<div class="min-h-0 flex-1">
			{#if view === "rules"}
				<RulesEditor bind:this={rulesEditor} onUpdate={updateRules} onApprove={approveRules} />
			{:else if selected}
				<ItemWorkspace
					bind:this={workspace}
					{store}
					entry={selected}
					{index}
					total={entries.length}
					{now}
					onForward={forward}
					onDrop={drop}
					onCopyURL={copyURL}
				/>
			{:else}
				<div class="cp-empty flex h-full flex-col items-center justify-center gap-2">
					<div class="text-center opacity-60">
						<h3 class="text-base font-bold">Nothing intercepted</h3>
						<p class="text-xs">{$interceptFlag ? "Intercept all is on" : rulesUntrusted ? "Rules need approval" : "Rules decide what's intercepted"}</p>
					</div>
					<!-- Rules to review are for reading: a phone's keyboard would cover them. -->
					<button class="btn btn-sm {primary}" on:click={() => showRules(!rulesUntrusted)}>
						<FileCode size={14} class="mr-1" />{rulesUntrusted ? "Review rules" : "Edit rules"}
					</button>
				</div>
			{/if}
		</div>
	</div>
</div>

<style>
	/* The mobile layout (html.mobile, lib/platform.js). The selectors are
	   global, as app.css's shared mobile rules are, so they weigh the same
	   against Skeleton's and Tailwind's classes. */
	@media (max-width: 40rem) {
		:global(html.mobile .cp-switch) {
			padding-top: 0.375rem;
			padding-bottom: 0.375rem;
		}
		:global(html.mobile .cp-switch > button) {
			flex: 1 1 0;
			height: 2rem;
		}
	}
</style>

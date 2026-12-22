<script>
	// The Sitemap's right-click context menu, mounted at page level beside
	// LedgerRowMenu (outside Dock so fixed positioning and menu typography stay
	// unconstrained on desktop and mobile). Shows the node's target, pair count
	// and live scope check verdict in RowMenu's header slot, and runs Query,
	// Copy and Tree actions.
	import { createEventDispatcher } from "svelte";
	import { getToastStore } from "@skeletonlabs/skeleton";
	import RowMenu from "./RowMenu.svelte";
	import { plural } from "./counts.js";
	import { formatScopeVerdict, parseSitemapNode, sitemapMenuItems } from "./sitemapMenu.js";
	import { toastDone, toastError } from "../toasts.js";
	import { scopeStore } from "../../stores/scopeStore.js";

	export let store;
	/** The node the Ledger query currently narrows to, or null. */
	export let activeNode = null;
	/** The Ledger query text, for mutually exclusive Query actions. */
	export let queryText = "";

	const dispatch = createEventDispatcher();
	const toastStore = getToastStore();

	let menu = { open: false, x: 0, y: 0, row: null };
	let checkResult = null;
	let checkToken = 0;

	/** Opens the context menu for `row` at viewport coordinates `(x, y)`. */
	export function openMenu({ row, x, y }) {
		if (!row?.node?.Name) return;
		const token = ++checkToken;
		checkResult = null;
		menu = { open: true, x, y, row };
		const { sampleUrl } = parseSitemapNode(row.node.Name);
		scopeStore
			.check(sampleUrl)
			.then((result) => {
				if (token === checkToken && menu.open) checkResult = result;
			})
			.catch(() => {
				// Keep the immediate known scope status if the live check fails.
			});
	}

	function onClose() {
		checkToken++;
		checkResult = null;
	}

	$: if (!menu.open && checkResult !== null) {
		checkToken++;
		checkResult = null;
	}

	$: scopeState = $scopeStore;
	$: parsed = menu.row ? parseSitemapNode(menu.row.node.Name) : null;
	$: verdict = menu.row
		? formatScopeVerdict({
				scopeEnabled: scopeState.enabled,
				inScope: menu.row.node.InScope !== false,
				defaultPolicy: scopeState.defaultPolicy,
				checkResult,
			})
		: null;
	$: menuItems =
		menu.open && menu.row
			? sitemapMenuItems({
					node: menu.row.node,
					open: menu.row.open,
					activeNode,
					queryText,
				})
			: [];

	function verdictDot(status) {
		if (status === "in") return "bg-success-500";
		if (status === "excluded") return "bg-error-500";
		if (status === "out") return "border border-surface-400";
		return "bg-surface-400/50";
	}

	function copyText(text, label) {
		navigator.clipboard
			.writeText(text ?? "")
			.then(() => toastDone(toastStore, `Copied ${label}`))
			.catch(() => toastError(toastStore, `Failed to copy ${label}`));
	}

	function runAction(action) {
		if (!action) return;
		switch (action.type) {
			case "query-choose":
				dispatch("choose", action.node);
				break;
			case "query-exclude":
				dispatch("exclude", action.node);
				break;
			case "copy":
				copyText(action.text, action.label);
				break;
			case "tree-toggle":
				store.toggle(action.node);
				break;
			case "tree-expand-subtree":
				store.expandSubtree(action.node);
				break;
		}
	}
</script>

<RowMenu
	bind:open={menu.open}
	x={menu.x}
	y={menu.y}
	pairs={[]}
	items={menuItems}
	extendHint={false}
	label={menu.row ? `Actions for ${menu.row.node.Name}` : "Sitemap actions"}
	on:action={(e) => runAction(e.detail)}
	on:close={onClose}
>
	<svelte:fragment slot="header">
		{#if menu.row && parsed}
			<div class="flex items-center justify-between gap-2">
				<span class="truncate font-mono font-semibold" title={menu.row.node.Name}>
					{parsed.isOrigin ? parsed.authority : parsed.path}
				</span>
				<span class="flex-none font-mono text-3xs tabular-nums opacity-60">
					{plural(menu.row.node.Pairs, "pair")}
				</span>
			</div>
			{#if verdict}
				<div class="mt-1 flex items-center gap-1.5 text-3xs" data-testid="sitemap-menu-verdict">
					<span class="h-1.5 w-1.5 flex-none rounded-full {verdictDot(verdict.status)}" data-scope-verdict={verdict.status}></span>
					<span class="truncate opacity-80" title={verdict.text}>{verdict.text}</span>
				</div>
			{/if}
		{/if}
	</svelte:fragment>
</RowMenu>

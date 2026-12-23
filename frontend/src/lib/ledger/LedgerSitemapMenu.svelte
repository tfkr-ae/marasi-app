<script context="module">
	// Tracks the active sticky "unmatched traffic is still captured" toast so
	// including several nodes in a row never stacks duplicates, even across
	// route transitions.
	let activeUnmatchedToastId = null;
</script>

<script>
	// The Sitemap's right-click context menu, mounted at page level beside
	// LedgerRowMenu (outside Dock so fixed positioning and menu typography stay
	// unconstrained on desktop and mobile). Shows the node's target, pair count
	// and live scope check verdict in RowMenu's header slot, and runs Scope,
	// Query, Copy and Tree actions.
	import { createEventDispatcher } from "svelte";
	import { get } from "svelte/store";
	import { getModalStore, getToastStore } from "@skeletonlabs/skeleton";
	import RowMenu from "./RowMenu.svelte";
	import { plural } from "./counts.js";
	import { formatScopeVerdict, parseSitemapNode, sitemapMenuItems } from "./sitemapMenu.js";
	import {
		applySitemapDomainScopeAction,
		applySitemapGlobalExclude,
		applySitemapScopeAction,
		createScopeMatcher,
		formatGlobalExcludeToast,
		formatScopeMutationToast,
		formatUnmatchedCapturedToast,
		scopeWriteErrorText,
		sitemapCustomRuleMeta,
		sitemapParentOrigin,
		sitemapTargetLabel,
		UNMATCHED_SKIPPED_MESSAGE,
		undoSitemapGlobalExclude,
		undoSitemapScopeResult,
	} from "./sitemapScope.js";
	import { goToRoute } from "../navigation.js";
	import { isSuperseded } from "../service/errors.js";
	import { toastDone, toastError, toastUndo, toastWarning } from "../toasts.js";
	import { ruleErrorText } from "../../stores/createScopeStore.js";
	import { oneLine } from "../oneLine.js";
	import { globalScopeStore, scopeStore } from "../../stores/scopeStore.js";

	export let store;
	/** The node the Ledger query currently narrows to, or null. */
	export let activeNode = null;
	/** The Ledger query text, for mutually exclusive Query actions. */
	export let queryText = "";

	const dispatch = createEventDispatcher();
	const modalStore = getModalStore();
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
	$: if (activeUnmatchedToastId !== null && (!scopeState.enabled || scopeState.defaultPolicy !== "in")) {
		const id = activeUnmatchedToastId;
		activeUnmatchedToastId = null;
		toastStore.close(id);
	}
	$: scopeMatcher = scopeState.loaded ? createScopeMatcher(scopeState) : null;
	$: parsed = menu.row ? parseSitemapNode(menu.row.node.Name) : null;
	$: scopeDecision = (() => {
		if (!menu.row) return null;
		if (checkResult) {
			if (checkResult.rule) return checkResult.rule.action === "exclude" ? "exclude" : "include";
			return "unmatched";
		}
		if (scopeMatcher && (!scopeMatcher.hasUnsupportedRules || scopeState.defaultPolicy === "in")) {
			return scopeMatcher.matchNode(menu.row.node).decision;
		}
		return null;
	})();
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
					scope: {
						scopeEnabled: checkResult ? checkResult.scopeEnabled : scopeState.enabled,
						defaultPolicy: scopeState.defaultPolicy,
						decision: scopeDecision,
						inScope: checkResult ? checkResult.inScope : menu.row.node.InScope !== false,
						partialInScope: Boolean(menu.row.partialInScope),
					},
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

	function showScopeToast(toast, { result = null, sampleUrl = "", onUndo = null, callback = undefined } = {}) {
		const runToastAction = (type) => {
			if (type === "undo") {
				if (onUndo) {
					onUndo();
					return;
				}
				undoSitemapScopeResult({ scopeStore, result })
					.then(() => toastDone(toastStore, "Undone"))
					.catch((err) => {
						if (isSuperseded(err)) return;
						const detail = ruleErrorText(err);
						toastError(toastStore, "Failed to undo scope change", detail || err);
					});
			} else if (type === "open-compass") {
				scopeStore.setTestUrl(sampleUrl);
				goToRoute("/compass");
			} else if (type === "enable-scope") {
				scopeStore
					.setEnabled(true)
					.then(() => toastDone(toastStore, "Scope turned on"))
					.catch((err) => toastError(toastStore, "Failed to turn scope on", err));
			} else if (type === "set-policy-out") {
				scopeStore
					.setDefaultPolicy("out")
					.then(() => toastDone(toastStore, UNMATCHED_SKIPPED_MESSAGE))
					.catch((err) => toastError(toastStore, "Failed to set the default policy", err));
			}
		};

		const extra = {
			...(toast.sticky ? { sticky: true } : {}),
			...(callback ? { callback } : {}),
		};
		const hasExtra = Object.keys(extra).length > 0;

		if (toast.kind === "warning") {
			const options = toast.action
				? { ...extra, action: { label: toast.action.label, response: () => runToastAction(toast.action.type) } }
				: hasExtra
					? extra
					: undefined;
			return toastWarning(toastStore, toast.message, options);
		} else if (toast.action?.type === "undo" && !hasExtra) {
			return toastUndo(toastStore, toast.message, () => runToastAction("undo"));
		} else if (toast.action) {
			return toastDone(toastStore, toast.message, {
				...extra,
				action: { label: toast.action.label, response: () => runToastAction(toast.action.type) },
			});
		} else {
			return toastDone(toastStore, toast.message, hasExtra ? extra : undefined);
		}
	}

	async function runScopeMutation({ targetLabel, sampleUrl, status, mutate }) {
		const verb = status === "in" ? "include" : "exclude";
		let result;
		try {
			result = await mutate();
		} catch (err) {
			if (isSuperseded(err)) return;
			const detail = scopeWriteErrorText(err);
			toastError(toastStore, `Failed to ${verb} ${targetLabel}`, detail || err);
			return;
		}

		const currentScope = get(scopeStore);
		const toast = formatScopeMutationToast({
			targetLabel,
			status,
			result,
			scopeEnabled: currentScope.enabled,
		});
		showScopeToast(toast, { result, sampleUrl });

		const unmatchedToast = formatUnmatchedCapturedToast({
			status,
			result,
			scopeEnabled: currentScope.enabled,
			defaultPolicy: currentScope.defaultPolicy,
		});
		if (unmatchedToast && activeUnmatchedToastId === null) {
			activeUnmatchedToastId = showScopeToast(unmatchedToast, {
				callback: ({ id, status: toastStatus }) => {
					if (toastStatus === "closed" && activeUnmatchedToastId === id) {
						activeUnmatchedToastId = null;
					}
				},
			});
		}
	}

	async function runScopeGlobalExclude(nodeName) {
		const targetLabel = sitemapTargetLabel(nodeName);
		let created;
		try {
			created = await applySitemapGlobalExclude({ globalScopeStore, node: nodeName });
		} catch (err) {
			if (isSuperseded(err)) return;
			const detail = ruleErrorText(err);
			toastError(toastStore, `Failed to exclude ${targetLabel} in all projects`, detail || err);
			return;
		}

		const currentScope = get(scopeStore);
		const toast = formatGlobalExcludeToast({
			targetLabel: created.targetLabel,
			scopeEnabled: currentScope.enabled,
		});
		showScopeToast(toast, {
			onUndo: () => {
				undoSitemapGlobalExclude({ globalScopeStore, rule: created.rule })
					.then(() => toastDone(toastStore, "Undone"))
					.catch((err) => {
						if (isSuperseded(err)) return;
						const detail = ruleErrorText(err);
						toastError(toastStore, "Failed to undo global scope change", detail || err);
					});
			},
		});
	}

	function runAction(action) {
		if (!action) return;
		switch (action.type) {
			case "scope-put": {
				const node = parseSitemapNode(action.node);
				runScopeMutation({
					targetLabel: sitemapTargetLabel(node),
					sampleUrl: node.sampleUrl,
					status: action.status,
					mutate: () => applySitemapScopeAction({ scopeStore, node, status: action.status }),
				});
				break;
			}
			case "scope-domain": {
				const node = parseSitemapNode(action.node);
				if (!node.parentDomain) break;
				runScopeMutation({
					targetLabel: `*.${node.parentDomain}`,
					sampleUrl: node.sampleUrl,
					status: action.status,
					mutate: () => applySitemapDomainScopeAction({ scopeStore, node, status: action.status }),
				});
				break;
			}
			case "scope-host": {
				const node = parseSitemapNode(sitemapParentOrigin(action.node));
				runScopeMutation({
					targetLabel: sitemapTargetLabel(node),
					sampleUrl: node.sampleUrl,
					status: action.status,
					mutate: () => applySitemapScopeAction({ scopeStore, node, status: action.status }),
				});
				break;
			}
			case "scope-global-exclude":
				runScopeGlobalExclude(action.node);
				break;
			case "scope-custom":
				modalStore.trigger({
					type: "component",
					component: "CompassRule",
					meta: sitemapCustomRuleMeta(action.node),
				});
				break;
			case "scope-check-compass": {
				const { sampleUrl } = parseSitemapNode(action.node);
				scopeStore.setTestUrl(sampleUrl);
				goToRoute("/compass");
				break;
			}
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
					{oneLine(parsed.isOrigin ? parsed.authority : parsed.path)}
				</span>
				<span class="flex-none font-mono text-3xs tabular-nums text-dim-60">
					{plural(menu.row.node.Pairs, "pair")}
				</span>
			</div>
			{#if verdict}
				<div class="mt-1 flex items-center gap-1.5 text-3xs" data-testid="sitemap-menu-verdict">
					<span class="h-1.5 w-1.5 flex-none rounded-full {verdictDot(verdict.status)}" data-scope-verdict={verdict.status}></span>
					<span class="truncate text-dim-80" title={verdict.text}>{verdict.text}</span>
				</div>
			{/if}
		{/if}
	</svelte:fragment>
</RowMenu>

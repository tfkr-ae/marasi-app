<script>
	// The CyberChef workspace: kept mounted inside the root layout's `{#key $pagesKey}`
	// once first visited so warm route switches back to /cyberchef are instant
	// without tearing down and rebooting the CyberChef iframe.
	import { onDestroy } from "svelte";
	import { get } from "svelte/store";
	import { getModalStore, getToastStore, modeCurrent } from "@skeletonlabs/skeleton";
	import { ChefHat, Copy, FilePlus, Paperclip, PanelRight, Pencil, Play, Replace, Trash2 } from "lucide-svelte";
	import MarasiMenu from "../../components/MarasiMenu/MarasiMenu.svelte";
	import { registerMenuActions } from "../../keybindings/app.js";
	import DocumentTabs from "../DocumentTabs.svelte";
	import DocumentStatusBanner from "../DocumentStatusBanner.svelte";
	import InsertPanel from "../InsertPanel.svelte";
	import AttachDialog from "../AttachDialog.svelte";
	import ChefFrame from "./ChefFrame.svelte";
	import ChefSourceBar from "./ChefSourceBar.svelte";
	import { recipes, toolDocuments } from "../documents.js";
	import { deleteDocument, renameDocument, switchDocument } from "../documentPrompts.js";
	import { recipeKind } from "../toolDocuments.js";
	import { chefInbox, drainInbox, pairInput, swapInput } from "./send.js";
	import { recipeFile } from "./recipeFile.js";
	import { ledgerStore } from "../../../stores/ledgerStore.js";
	import { toastDone, toastError, toastWarning } from "../../toasts.js";
	import { confirmModal } from "../../modals.js";
	import { neutralVariant, primaryVariant } from "../../launchpad/format.js";
	import { chefShown } from "../../platform.js";

	export let active = true;

	const modalStore = getModalStore();
	const toastStore = getToastStore();

	$: current = $recipes.items.find((r) => r.id === $recipes.openId) ?? $recipes.items[0];

	let frame;
	let adapter = null;
	let loading = true;
	let failed = false;
	let resolving = false;

	const flush = () => frame?.flush();
	const unregisterFlush = toolDocuments.registerFlushSource(() => frame?.flush());

	const rename = (id) => renameDocument(modalStore, recipes, id, "recipe");
	const retrySave = async (id) => {
		await flush();
		return recipes.retrySave(id);
	};
	const remove = async (id) => {
		await flush();
		await deleteDocument(modalStore, recipes, id, "recipe", recipeKind.isEmpty, { toastStore });
	};
	const duplicate = async () => {
		if (!current) return;
		await flush();
		try {
			await recipes.duplicate(current.id);
		} catch (err) {
			toastError(toastStore, "Duplicate failed", err);
		}
	};
	const switchRecipe = () => switchDocument(modalStore, recipes, "recipe", "cyberchef.switch-recipe");

	async function runResolution(label, action, { flushBefore = false } = {}) {
		if (!current || resolving) return;
		resolving = true;
		try {
			if (flushBefore) await flush();
			const targetId = current?.id;
			if (!targetId) return;
			const res = await action(targetId);
			if (res && !res.ok && res.error) {
				if (res.conflict) toastWarning(toastStore, "Changed again on another client");
				else if (!res.detached) toastError(toastStore, label, res.error);
			}
		} catch (err) {
			toastError(toastStore, label, err);
		} finally {
			resolving = false;
		}
	}

	const keepMine = () => runResolution("Keep mine failed", recipes.keepMine, { flushBefore: true });
	const loadTheirs = () => runResolution("Load theirs failed", recipes.loadTheirs);
	const saveCopy = () => runResolution("Save copy failed", recipes.saveMineAsCopy, { flushBefore: true });
	const saveAsNew = () => runResolution("Save as new failed", recipes.saveDetachedAsNew, { flushBefore: true });
	const discardDetached = () => {
		if (!current || resolving) return;
		recipes.discardDetached(current.id);
	};

	let inserting = Promise.resolve();
	$: if (active && adapter && $chefInbox.length) {
		inserting = inserting
			.then(() => frame?.settled())
			.then(() => drainInbox(chefInbox, adapter, (num, source) => frame?.setSource(num, source)))
			.then(flush)
			.catch((err) => toastError(toastStore, "Send to CyberChef failed", err));
	}

	function onError(event) {
		if (event.detail?.kind === "recipe") {
			toastError(toastStore, "Recipe didn't load", event.detail.error);
			return;
		}
		failed = true;
		toastError(toastStore, "CyberChef didn't load", event.detail.error);
	}

	let showInsert = false;
	async function insertPair(pair) {
		try {
			const details = await ledgerStore.getDetails(pair.id);
			const raw = details?.Request?.Raw;
			if (raw == null) return;
			chefInbox.update((list) => [...list, pairInput(pair.id, raw)]);
		} catch (err) {
			toastError(toastStore, "Insert failed", err);
		}
	}

	let openInput = { num: null, source: null };
	let swapping = false;
	const confirmReplace = () =>
		new Promise((resolve) =>
			modalStore.trigger(
				confirmModal({
					title: "Replace your edits?",
					body: "This input changed since it was inserted.",
					buttonTextConfirm: "Replace",
					response: (yes) => resolve(Boolean(yes)),
				}),
			),
		);
	async function swapSource(want) {
		const { num, source } = openInput;
		if (!adapter || !source || swapping) return;
		swapping = true;
		try {
			const details = await ledgerStore.getDetails(source.pairId);
			const currentTab = (await adapter.getInputTabs()).find((tab) => tab.num === num)?.text ?? "";
			const result = swapInput(source, currentTab, details, want);
			if (result.refused) {
				toastDone(toastStore, "No response yet");
				return;
			}
			if (result.ask && !(await confirmReplace())) return;
			await adapter.replaceInput(num, result.text);
			await frame?.setSource(num, result.source);
		} catch (err) {
			toastError(toastStore, "Swap failed", err);
		} finally {
			swapping = false;
		}
	}

	function openAttach() {
		if (!adapter || get(modalStore)[0]) return;
		const id = current.id;
		const ready = adapter;
		modalStore.trigger({
			type: "component",
			component: {
				ref: AttachDialog,
				props: {
					documents: recipes,
					docId: id,
					formats: [],
					makeFile: async () => {
						await flush();
						const resolvedId = recipes.resolveId(id);
						const recipe = get(recipes).items.find((r) => r.id === resolvedId);
						return recipeFile(recipe, { output: await ready.currentOutput(), openTab: ready.openTab() });
					},
				},
			},
			toggleAction: "cyberchef.attach",
		});
	}

	const menu = [
		{ actionId: "cyberchef.bake", icon: Play, handler: () => adapter?.bake() },
		{ actionId: "cyberchef.new-recipe", icon: FilePlus, handler: () => recipes.create() },
		{ actionId: "cyberchef.switch-recipe", icon: Replace, handler: switchRecipe },
		{ actionId: "cyberchef.rename-recipe", icon: Pencil, handler: () => rename(current.id) },
		{ actionId: "cyberchef.duplicate-recipe", icon: Copy, handler: duplicate },
		{ actionId: "cyberchef.insert", icon: PanelRight, handler: () => (showInsert = !showInsert) },
		{ actionId: "cyberchef.attach", icon: Paperclip, handler: openAttach },
		{ actionId: "cyberchef.delete-recipe", icon: Trash2, handler: () => remove(current.id) },
	];

	let unregisterMenu = null;
	$: if (active && !unregisterMenu) {
		unregisterMenu = registerMenuActions(menu);
	} else if (!active && unregisterMenu) {
		unregisterMenu();
		unregisterMenu = null;
		showInsert = false;
	}
	onDestroy(() => {
		unregisterFlush();
		unregisterMenu?.();
		if (current) recipes.flush(current.id);
	});
</script>

{#if active}
	<MarasiMenu paletteTier="page" pageName="CyberChef" pageEntries={menu} />
{/if}

{#if !$chefShown}
	<div class="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-xs opacity-70">
		<ChefHat size="24" />
		CyberChef needs a wider screen.
	</div>
{:else}
	<div class="flex h-full min-h-0 flex-col" data-testid="cyberchef-page">
		<DocumentTabs documents={recipes} noun="recipe" onRename={rename} onDelete={remove} onRetry={retrySave}>
			<button type="button" class="btn btn-sm {neutralVariant($modeCurrent)}" on:click={duplicate}>Duplicate</button>
			<button
				type="button"
				class="btn btn-sm {showInsert ? primaryVariant($modeCurrent) : neutralVariant($modeCurrent)}"
				aria-pressed={showInsert}
				data-testid="cyberchef-insert"
				on:click={() => (showInsert = !showInsert)}>Insert</button
			>
			<button
				type="button"
				class="btn btn-sm {neutralVariant($modeCurrent)}"
				data-testid="cyberchef-attach"
				disabled={!adapter}
				on:click={openAttach}>Attach…</button
			>
		</DocumentTabs>
		<DocumentStatusBanner
			doc={current}
			noun="recipe"
			busy={resolving}
			onKeepMine={keepMine}
			onLoadTheirs={loadTheirs}
			onSaveCopy={saveCopy}
			onSaveAsNew={saveAsNew}
			onDiscard={discardDetached}
		/>
		<div class="flex min-h-0 flex-1">
			<div class="flex min-w-0 flex-1 flex-col">
				{#if openInput.source && adapter && !loading}
					<ChefSourceBar source={openInput.source} busy={swapping} onSwap={swapSource} />
				{/if}
				<div class="relative min-h-0 flex-1">
					<ChefFrame
						bind:this={frame}
						recipe={current}
						{active}
						ensureLoaded={recipes.ensureLoaded}
						on:ready={(event) => {
							failed = false;
							adapter = event.detail.adapter;
						}}
						on:loading={(event) => {
							loading = event.detail;
							if (event.detail && adapter) failed = false;
						}}
						on:change={(event) =>
							recipes.change(event.detail.id, {
								operations: event.detail.operations,
								inputs: event.detail.inputs,
								sources: event.detail.sources,
							})}
						on:leave={(event) => recipes.flush(event.detail.id)}
						on:open={(event) => (openInput = event.detail)}
						on:error={onError}
						on:saveRecipe={() => rename(current.id)}
						on:loadRecipe={switchRecipe}
					/>
					{#if loading || failed}
						<div class="absolute inset-0 flex items-center justify-center bg-surface-50/80 text-xs dark:bg-surface-900/80">
							{failed ? "CyberChef didn't load" : "Loading CyberChef…"}
						</div>
					{/if}
				</div>
			</div>
			{#if showInsert}
				<aside class="flex w-80 max-w-[60%] shrink-0 flex-col border-l border-surface-500/30 bg-surface-50 dark:bg-surface-900">
					<InsertPanel
						kinds={["pair"]}
						title="Insert Input"
						onPick={insertPair}
						onClose={() => (showInsert = false)}
					/>
				</aside>
			{/if}
		</div>
	</div>
{/if}

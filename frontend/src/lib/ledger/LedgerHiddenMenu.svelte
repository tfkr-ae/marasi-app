<script>
	// The Ledger toolbar's Hidden button and menu: what the Ledger leaves
	// out. Sources come first, each with its request count; a Marasi that
	// can't hide sources shows none. Below them it edits the project's
	// content-type exclusion through the Ledger store: group chips (major/*
	// for a whole major type), a find box that can add an unseen type or
	// major/*, and Shown and Hidden lists with pair counts from
	// CountContentTypes, reloaded each time the menu opens. Each part says
	// whether the project follows its app default, which Settings edits;
	// "Reset to default" there drops the project's own list of that part only.
	import { onMount, tick } from "svelte";
	import { ChevronDown, EyeOff, Plus, Search } from "lucide-svelte";
	import { getModalStore, getToastStore, modeCurrent } from "@skeletonlabs/skeleton";
	import { primaryVariant } from "../launchpad/format.js";
	import { ledgerStore } from "../../stores/ledgerStore";
	import { select } from "../storeSelect.js";
	import { SOURCES } from "./sources.js";
	import { confirmModal } from "../modals.js";
	import { toastError } from "../toasts.js";
	import {
		CONTENT_TYPE_GROUPS,
		groupBlockedBy,
		groupState,
		hideAll,
		normalizeContentType,
		toggleGroup,
		toggleType,
		typeLabel,
		typeLists,
	} from "./contentTypes.js";

	const modalStore = getModalStore();
	const toastStore = getToastStore();
	const exclusion = select(ledgerStore, (state) => state.exclusion);
	const exclusionFailed = select(ledgerStore, (state) => state.exclusionFailed);
	const ownExclusion = select(ledgerStore, (state) => state.ownExclusion);
	const sourceExclusion = select(ledgerStore, (state) => state.sourceExclusion);
	const ownSources = select(ledgerStore, (state) => state.ownSources);
	const sourcesFailed = select(ledgerStore, (state) => state.sourcesFailed);
	const sourcesSupported = select(ledgerStore, (state) => state.sourcesSupported);
	const supportedSources = select(ledgerStore, (state) => state.supportedSources);
	const typeCounts = select(ledgerStore, (state) => state.typeCounts);

	let open = false;
	let find = "";
	let findBox;
	let root;
	let panel;
	let button;
	// What had focus when show() opened the menu; Escape gives it back.
	let opener = null;
	// The last change, until the rows and counts have been read again.
	let changing = Promise.resolve();
	let idleOpen = false;

	$: shownSources = $supportedSources ? SOURCES.filter(({ id }) => $supportedSources.includes(id)) : SOURCES;
	$: primary = primaryVariant($modeCurrent);
	$: lists = typeLists($typeCounts.counts, $exclusion, find);
	// Types with traffic, so a chip also covers those it claims by suffix.
	$: seenTypes = ($typeCounts.counts ?? []).map((c) => c.ContentType);
	// The exclusion itself once it hides every group and type with traffic.
	$: allHidden = hideAll($exclusion, seenTypes);
	// The badge counts hidden sources and types with traffic: the default
	// exclusion holds many types that never appear.
	$: hiddenWithTraffic = $typeCounts.loaded
		? typeLists($typeCounts.counts, $exclusion).hidden.length +
			$sourceExclusion.filter((id) => $typeCounts.sources[id] > 0).length
		: 0;

	// The counts never hold up the table: they load once for the badge, and
	// again on each open since traffic keeps arriving. Visiting the page
	// again doesn't reread them.
	onMount(() => {
		if (!$typeCounts.loaded) ledgerStore.loadTypeCounts();
	});

	function setOpen(next) {
		open = next;
		if (open) {
			if ($exclusionFailed || $sourcesFailed) ledgerStore.reloadExclusion();
			ledgerStore.loadTypeCounts();
		} else {
			find = "";
			opener = null;
		}
	}

	/**
	 * Opens the menu with its panel focused, so Tab goes on to its controls
	 * and a phone's keyboard stays down.
	 */
	export async function show() {
		const from = document.activeElement;
		if (!open) setOpen(true);
		opener = from;
		await tick();
		panel?.focus();
	}

	/** Opens the menu with its find box focused, or closes it if the box already has focus. */
	export async function focusFind() {
		if (open && document.activeElement === findBox) {
			setOpen(false);
			return;
		}
		if (!open) setOpen(true);
		await tick();
		findBox?.focus();
	}

	function sameExclusion(a, b) {
		const normA = [...new Set(a.map(normalizeContentType))];
		const normB = [...new Set(b.map(normalizeContentType))];
		return normA.length === normB.length && normA.every((v, i) => v === normB[i]);
	}

	function change(next) {
		if (sameExclusion(next, $exclusion)) return;
		changing = ledgerStore.saveExclusion(next).catch((err) => {
			console.error("Saving the content-type exclusion failed:", err);
			toastError(toastStore, "Failed to save hidden content types");
		});
	}

	function toggleSource(id) {
		const next = $sourceExclusion.includes(id) ? $sourceExclusion.filter((s) => s !== id) : [...$sourceExclusion, id];
		changing = ledgerStore.saveSources(next).catch((err) => {
			console.error("Saving the hidden sources failed:", err);
			toastError(toastStore, "Failed to save hidden sources");
		});
	}

	// Two checkboxes put it back, so unlike the content types' it asks nothing.
	function resetSources() {
		changing = ledgerStore.resetSources().catch((err) => {
			console.error("Resetting the hidden sources failed:", err);
			toastError(toastStore, "Failed to reset hidden sources");
		});
	}

	function addFound() {
		if (!lists.addable) return;
		change([...$exclusion, lists.addable]);
		find = "";
	}

	function confirmReset() {
		modalStore.trigger(
			confirmModal({
				title: "Reset to the app default?",
				body: "This project drops its own list of hidden content types and follows the app default from Settings.",
				response: (ok) => {
					if (!ok) return;
					ledgerStore.resetExclusion().catch((err) => {
						console.error("Resetting the content-type exclusion failed:", err);
						toastError(toastStore, "Failed to reset hidden content types");
					});
				},
			}),
		);
	}

	function onWindowPointerDown(e) {
		if (open && root && !root.contains(e.target)) setOpen(false);
	}

	// Focuses `from`, or what stands for it once it is gone: a change here
	// removes the status bar's "N hidden" and draws it anew, or not at all.
	function focusBack(from) {
		const back = from.isConnected ? from : (document.getElementById("ledgerStatusHidden") ?? button);
		back?.focus();
	}

	async function giveBack(from) {
		focusBack(from);
		// It can also go just after, when the change is still being read.
		await changing;
		await tick();
		if (!from.isConnected && document.activeElement === document.body) focusBack(from);
	}

	function onKeydown(e) {
		if (e.key === "Escape" && open) {
			e.preventDefault();
			e.stopPropagation();
			const back = opener;
			setOpen(false);
			if (back) giveBack(back);
		}
	}

	function chipTitle(group, state, blockedBy) {
		if (blockedBy) return `Hidden by ${blockedBy.join(", ")}`;
		if (state === "partial") return `Partly hidden; click to toggle ${group.types.join(", ")}`;
		return `${state === "shown" ? "Hide" : "Show"} ${group.types.join(", ")}`;
	}
</script>

<!-- Escape closes the open menu wherever focus is, before other handlers see it. -->
<svelte:window on:pointerdown={onWindowPointerDown} on:keydown|capture={onKeydown} />

<div class="toolbar-menu relative flex items-stretch border-l border-surface-300-600-token" bind:this={root}>
	<button
		id="ledgerHiddenButton"
		bind:this={button}
		type="button"
		class="flex items-center gap-1.5 px-3 text-sm hover:bg-surface-200-700-token {open
			? 'bg-surface-200-700-token'
			: ''}"
		title="What the Ledger hides"
		aria-expanded={open}
		aria-controls="ledgerHiddenMenu"
		on:click={() => setOpen(!open)}
	>
		<EyeOff size={15} class="opacity-70" />
		<span class="toolbar-label">Hidden</span>
		{#if hiddenWithTraffic}
			<span
				id="ledgerHiddenCount"
				class="badge {primary} px-1.5 py-0 text-3xs"
				title="Hidden sources and types with traffic">{hiddenWithTraffic}</span
			>
		{/if}
	</button>

	{#if open}
		<div
			id="ledgerHiddenMenu"
			bind:this={panel}
			tabindex="-1"
			class="toolbar-panel absolute right-0 top-full z-40 flex max-h-[70vh] w-[26rem] flex-col border border-surface-300-600-token bg-surface-100-800-token text-sm shadow-xl focus:outline-none"
			role="dialog"
			aria-label="Hidden"
		>
			{#if $sourcesFailed}
				<div class="flex items-center justify-between gap-3 border-b border-surface-300-600-token p-3 text-xs">
					<span class="min-w-0 text-error-500" role="alert">Couldn't read hidden sources.</span>
					<button
						type="button"
						class="btn btn-sm flex-none rounded-none px-2 py-1 text-xs {primary}"
						on:click={() => ledgerStore.reloadExclusion()}
					>
						Retry
					</button>
				</div>
			{:else if $sourcesSupported}
				<div
					id="ledgerSources"
					class="flex-none border-b border-surface-300-600-token pb-1"
					role="group"
					aria-labelledby="ledgerSourcesTitle"
				>
					<div id="ledgerSourcesTitle" class="px-3 pb-1 pt-2 text-xs uppercase tracking-wide opacity-70">Sources</div>
					{#each shownSources as { id, label } (id)}
						{@const hidden = $sourceExclusion.includes(id)}
						{@const count = $typeCounts.sources[id]}
						<label
							class="ledger-sources-row flex cursor-pointer items-center gap-2 px-3 py-1 hover:bg-surface-200-700-token {hidden
								? 'opacity-70 hover:opacity-100'
								: ''}"
							data-source={id}
						>
							<input type="checkbox" class="checkbox" checked={!hidden} on:change={() => toggleSource(id)} />
							<span class="min-w-0 flex-1 truncate text-xs">{label}</span>
							<span class="w-16 text-right text-xs tabular-nums">{count == null ? "…" : count.toLocaleString()}</span>
						</label>
					{/each}
					<div class="flex items-center justify-between px-3 py-1 text-xs">
						<span id="ledgerSourcesSource" class="opacity-70">
							{#if $ownSources}
								This project's own choice
							{:else if $ownSources === false}
								Following the app default
							{/if}
						</span>
						{#if $ownSources}
							<button id="ledgerSourcesReset" type="button" class="hover:underline" on:click={resetSources}
								>Reset to default</button
							>
						{/if}
					</div>
				</div>
			{/if}
			{#if $exclusionFailed}
				<div class="flex items-center justify-between gap-3 p-3 text-xs">
					<span class="min-w-0 text-error-500" role="alert">Couldn't read hidden content types.</span>
					<button
						type="button"
						class="btn btn-sm flex-none rounded-none px-2 py-1 text-xs {primary}"
						on:click={() => ledgerStore.reloadExclusion()}
					>
						Retry
					</button>
				</div>
			{:else}
			<div class="flex flex-col gap-2 border-b border-primary-500 p-2">
				<div class="input-group input-group-divider grid-cols-[auto_minmax(0,1fr)] rounded-none">
					<div class="input-group-shim"><Search size={14} /></div>
					<input
						id="ledgerTypesFind"
						bind:this={findBox}
						bind:value={find}
						on:keydown={(e) => {
							if (e.key === "Enter") {
								e.preventDefault();
								addFound();
							}
						}}
						class="min-w-0 font-mono text-xs"
						type="text"
						autocomplete="off"
						spellcheck="false"
						placeholder="Find or hide a type, or major/*…"
					/>
				</div>
				<div class="flex flex-wrap gap-1">
					{#each CONTENT_TYPE_GROUPS as group (group.label)}
						{@const state = groupState(group, $exclusion, seenTypes)}
						{@const blockedBy = groupBlockedBy(group, $exclusion, seenTypes)}
						<button
							type="button"
							class="ledger-types-group btn btn-sm rounded-none px-2 py-1 text-xs shadow-none {state === 'shown'
								? primary
								: 'variant-soft'}"
							data-state={state}
							aria-pressed={state === "shown"}
							disabled={Boolean(blockedBy)}
							title={chipTitle(group, state, blockedBy)}
							on:click={() => change(toggleGroup(group, $exclusion, seenTypes))}>{group.label}</button
						>
					{/each}
				</div>
				<div class="flex items-center justify-between text-xs">
					<span id="ledgerTypesSource" class="opacity-70">
						{#if $ownExclusion}
							This project's own list
						{:else if $ownExclusion === false}
							Following the app default
						{/if}
					</span>
					{#if $ownExclusion}
						<button id="ledgerTypesReset" type="button" class="hover:underline" on:click={confirmReset}
							>Reset to default</button
						>
					{/if}
				</div>
			</div>

			<div class="overflow-auto pb-1">
				{#if lists.addable}
					<button
						id="ledgerTypesAdd"
						type="button"
						class="flex w-full items-center gap-2 px-3 py-2 text-left text-xs hover:bg-surface-200-700-token"
						on:click={addFound}
						><Plus size={14} /> Hide <span class="font-mono">{lists.addable}</span></button
					>
				{/if}

				<div
					class="sticky top-0 flex justify-between bg-surface-100-800-token px-3 pb-1 pt-2 text-xs uppercase tracking-wide opacity-70"
				>
					<span>Shown ({lists.shown.length})</span>
					{#if allHidden !== $exclusion}
						<button
							id="ledgerTypesHideAll"
							type="button"
							class="normal-case tracking-normal hover:underline"
							on:click={() => change(allHidden)}>Hide all</button
						>
					{/if}
				</div>
				{#each lists.shown as entry (entry.contentType)}
					<label
						class="ledger-types-row flex cursor-pointer items-center gap-2 px-3 py-1 hover:bg-surface-200-700-token"
						data-type={entry.contentType}
					>
						<!-- Pairs with no response are never hidden. -->
						<input
							type="checkbox"
							class="checkbox"
							checked
							disabled={entry.contentType === ""}
							title={entry.contentType === "" ? "Pairs with no response are always shown" : ""}
							on:change={() => change(toggleType(entry.contentType, $exclusion))}
						/>
						<span
							class="min-w-0 flex-1 truncate text-xs {entry.contentType === '' ? 'italic opacity-70' : 'font-mono'}"
							>{typeLabel(entry.contentType)}</span
						>
						<span class="text-3xs opacity-60">{entry.group ?? ""}</span>
						<span class="w-12 text-right text-xs tabular-nums">{entry.count.toLocaleString()}</span>
					</label>
				{:else}
					<p class="px-3 py-1 text-xs opacity-60">No shown types match.</p>
				{/each}

				<div
					class="sticky top-0 flex justify-between bg-surface-100-800-token px-3 pb-1 pt-2 text-xs uppercase tracking-wide opacity-70"
				>
					<span>Hidden ({lists.hidden.length})</span>
					{#if $exclusion.length}
						<button
							type="button"
							class="normal-case tracking-normal hover:underline"
							on:click={() => change([])}>Show all</button
						>
					{/if}
				</div>
				{#each lists.hidden as entry (entry.contentType)}
					{@const byMajor = entry.hiddenBy !== entry.contentType}
					<label
						class="ledger-types-row flex cursor-pointer items-center gap-2 px-3 py-1 opacity-70 hover:bg-surface-200-700-token hover:opacity-100"
						data-type={entry.contentType}
					>
						<input
							type="checkbox"
							class="checkbox"
							disabled={byMajor}
							title={byMajor ? `Hidden by ${entry.hiddenBy}` : ""}
							on:change={() => change(toggleType(entry.contentType, $exclusion))}
						/>
						<span class="min-w-0 flex-1 truncate font-mono text-xs">{entry.contentType}</span>
						<span class="text-3xs opacity-60">{byMajor ? entry.hiddenBy : (entry.group ?? "")}</span>
						<span
							class="w-12 text-right text-xs tabular-nums"
							title="Showing this type adds {entry.count.toLocaleString()} rows"
							>+{entry.count.toLocaleString()}</span
						>
					</label>
				{/each}

				{#if lists.idle.length}
					<button
						type="button"
						class="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs opacity-70 hover:bg-surface-200-700-token hover:opacity-100"
						aria-expanded={idleOpen}
						on:click={() => (idleOpen = !idleOpen)}
					>
						<span
							>{lists.idle.length} more hidden {lists.idle.length === 1 ? "value" : "values"} with no
							traffic yet</span
						>
						<span class="text-primary-500 {idleOpen ? 'rotate-180' : ''}"><ChevronDown size={14} /></span>
					</button>
					{#if idleOpen}
						{#each lists.idle as entry (entry.contentType)}
							<label
								class="ledger-types-row flex cursor-pointer items-center gap-2 px-3 py-0.5 opacity-60 hover:bg-surface-200-700-token hover:opacity-100"
								data-type={entry.contentType}
							>
								<input
									type="checkbox"
									class="checkbox"
									on:change={() => change($exclusion.filter((t) => t !== entry.contentType))}
								/>
								<span class="min-w-0 flex-1 truncate font-mono text-xs">{entry.contentType}</span>
								<span class="text-3xs opacity-60">{entry.group ?? "custom"}</span>
							</label>
						{/each}
					{/if}
				{/if}
			</div>
			{/if}
		</div>
	{/if}
</div>

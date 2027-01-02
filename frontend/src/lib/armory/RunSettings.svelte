<script>
	// The run configuration: attack type, concurrency, HTTPS, single or
	// per-position wordlists, compact summary strip, and pinned Launch / Save as
	// draft footer. The page validates the configuration and passes the result
	// in; both actions wait on it.
	import { onDestroy } from "svelte";
	import { modeCurrent, SlideToggle } from "@skeletonlabs/skeleton";
	import { ChevronDown, Rocket } from "lucide-svelte";
	import { neutralVariant, primaryVariant } from "../launchpad/format.js";
	import WordlistPicker from "./WordlistPicker.svelte";
	import { resolveWireWordlists } from "./wordlistAssignment.js";

	export let attackType = "harpoon";
	export let useHTTPS = true;
	export let maxConcurrent = 10;
	export let sharedWordlist = "";
	export let perPositionWordlists = {};
	export let harpoonPerPosition = false;
	export let positions = [];
	export let wordlists = [];
	export let launching = false;
	export let validating = false;
	export let validationError = "";

	export let onAttackTypeChange = null;
	export let onHarpoonModeChange = null;
	export let onSetSharedWordlist = null;
	export let onSetPositionWordlist = null;
	export let onSetAllPositionWordlists = null;
	export let onHoverPosition = () => {};
	export let onRevealPosition = () => {};
	export let onPickParameters = () => {};
	/**
	 * Optional phone bottom-sheet callback for Ticket 05. When set, clicking any
	 * wordlist picker trigger delegates opening to this callback instead of
	 * rendering the desktop popover inline.
	 */
	export let onOpenPicker = null;
	export let onLaunch = () => {};
	export let onDraft = () => {};

	const attackTypes = ["harpoon", "broadside", "tandem", "maelstrom"];
	const attackDescriptions = {
		harpoon: "Tests one payload position at a time with one shared wordlist or one per position.",
		broadside: "Applies the same payload to every payload position at once.",
		tandem: "Advances one wordlist per position together in lockstep.",
		maelstrom: "Generates every combination across one wordlist per position.",
	};

	let openPicker = null; // null | "shared" | "fill-all" | number (position index)
	let triggerEls = {};

	$: primary = primaryVariant($modeCurrent);
	$: neutral = neutralVariant($modeCurrent);
	$: wire = resolveWireWordlists({
		attackType,
		positions,
		sharedWordlist,
		perPositionWordlists,
		harpoonPerPosition,
	});
	$: perPositionActive = wire.perPosition;
	$: assignedCount = perPositionActive ? wire.resolvedByPosition.filter(Boolean).length : wire.wireWordlists.length;
	$: blocked = launching || validating || !!validationError || (perPositionActive && positions.length > 0 && wire.missingCount > 0);

	// Close an open position picker if that position disappears, mode changes,
	// or phone-sheet mode takes over.
	$: if (onOpenPicker && openPicker !== null) openPicker = null;
	$: if (typeof openPicker === "number" && !positions.some((p) => p.index === openPicker)) {
		openPicker = null;
	}
	$: if (openPicker === "shared" && perPositionActive) openPicker = null;
	$: if ((openPicker === "fill-all" || typeof openPicker === "number") && !perPositionActive) openPicker = null;

	function shortVal(v) {
		if (v === "") return "(empty)";
		return v.length > 26 ? `${v.slice(0, 26)}…` : v;
	}

	function assignedFor(posIndex) {
		if (attackType === "harpoon") {
			return perPositionWordlists[posIndex] || sharedWordlist || "";
		}
		return perPositionWordlists[posIndex] || "";
	}

	function pickerMeta(target) {
		if (target === "shared") {
			return {
				mode: "shared",
				position: null,
				title: "Select shared wordlist",
				selected: sharedWordlist,
				defaultLabel: "",
				allowClear: Boolean(sharedWordlist),
				clearLabel: "Clear selection",
			};
		}
		if (target === "fill-all") {
			return {
				mode: "fill-all",
				position: null,
				title: "Set wordlist for all positions",
				selected: "",
				defaultLabel: "",
				allowClear: false,
				clearLabel: "Clear",
			};
		}
		const pos = positions.find((p) => p.index === target) ?? null;
		const explicit = perPositionWordlists[target] || "";
		const assigned = assignedFor(target);
		const canRevertToShared =
			attackType === "harpoon" && Boolean(sharedWordlist) && Boolean(explicit) && explicit !== sharedWordlist;
		return {
			mode: "position",
			position: pos,
			title: pos ? `Wordlist for #${pos.index} (${pos.location})` : `Wordlist for #${target}`,
			selected: assigned,
			defaultLabel: canRevertToShared ? sharedWordlist : "",
			allowClear: !canRevertToShared && Boolean(explicit) && !(attackType === "harpoon" && Boolean(sharedWordlist)),
			clearLabel: "Clear wordlist",
		};
	}

	function applyPick(target, value) {
		if (target === "shared") {
			if (onSetSharedWordlist) onSetSharedWordlist(value);
			else sharedWordlist = value;
			return;
		}
		if (target === "fill-all") {
			if (!value) return;
			if (onSetAllPositionWordlists) {
				onSetAllPositionWordlists(value);
			} else {
				const next = {};
				for (const p of positions) next[p.index] = value;
				perPositionWordlists = next;
			}
			return;
		}
		if (onSetPositionWordlist) {
			onSetPositionWordlist(target, value);
		} else {
			const next = { ...perPositionWordlists };
			if (!value) delete next[target];
			else next[target] = value;
			perPositionWordlists = next;
		}
	}

	function togglePicker(target) {
		const meta = pickerMeta(target);
		if (onOpenPicker) {
			onHoverPosition([]);
			onOpenPicker({
				...meta,
				onSelect: (value) => applyPick(target, value),
			});
			return;
		}
		openPicker = openPicker === target ? null : target;
	}

	function closePicker(returnFocus = false) {
		const prev = openPicker;
		openPicker = null;
		if (returnFocus && prev !== null) {
			triggerEls[String(prev)]?.focus?.();
		}
	}

	function handleAttackTypeSelect(event) {
		const next = event.currentTarget.value;
		openPicker = null;
		if (onAttackTypeChange) onAttackTypeChange(next);
		else attackType = next;
	}

	function handleHarpoonMode(perPos) {
		if (harpoonPerPosition === perPos) return;
		openPicker = null;
		if (onHarpoonModeChange) onHarpoonModeChange(perPos);
		else harpoonPerPosition = perPos;
	}

	function hoverPos(pos) {
		onHoverPosition([{ from: pos.from, to: pos.to, kind: "focus" }]);
	}

	$: activeMeta = openPicker !== null ? pickerMeta(openPicker) : null;
	$: activeAnchor = openPicker !== null ? triggerEls[String(openPicker)] ?? null : null;

	onDestroy(() => {
		onHoverPosition([]);
	});
</script>

<svelte:window on:click={() => openPicker !== null && closePicker(false)} />

<!-- Fills its parent (a flex column): the fields scroll, the footer stays put. -->
<div class="flex min-h-0 flex-1 flex-col" data-testid="armory-run-settings">
	<div class="min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
		<div class="space-y-1.5">
			<div class="grid grid-cols-2 gap-3">
				<label class="label min-w-0 space-y-1 text-xs">
					<span class="font-bold">Attack type</span>
					<select
						class="select h-8 py-1 text-sm"
						data-testid="armory-attack-type"
						value={attackType}
						on:change={handleAttackTypeSelect}
					>
						{#each attackTypes as type}
							<option value={type}>{type}</option>
						{/each}
					</select>
				</label>
				<label class="label min-w-0 space-y-1 text-xs">
					<span class="font-bold">Concurrency</span>
					<input
						class="input h-8 py-1 text-sm"
						data-testid="armory-concurrency"
						type="number"
						min="1"
						max="100"
						bind:value={maxConcurrent}
					/>
				</label>
			</div>
			<p class="text-xs leading-snug text-dim-60">{attackDescriptions[attackType]}</p>
		</div>

		<div class="flex items-center justify-between gap-2 text-xs">
			<span class="font-bold">Use HTTPS</span>
			<SlideToggle name="Armory HTTPS" label="Use HTTPS" size="sm" bind:checked={useHTTPS} />
		</div>

		<!-- Wordlists section -->
		<div class="space-y-2">
			<div class="flex items-center justify-between gap-2">
				<p class="text-xs font-bold">Wordlists</p>
				{#if attackType === "harpoon"}
					<div
						role="group"
						aria-label="Harpoon wordlist mode"
						data-testid="harpoon-mode-switch"
						class="inline-flex border border-surface-500/35 text-2xs"
					>
						<button
							type="button"
							data-testid="harpoon-mode-shared"
							aria-pressed={!harpoonPerPosition}
							class="px-2 py-0.5 font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-primary-500 {!harpoonPerPosition
								? 'bg-primary-500 text-white'
								: 'text-dim-70 hover:text-surface-900 dark:hover:text-surface-50'}"
							on:click={() => handleHarpoonMode(false)}
						>
							One for all
						</button>
						<button
							type="button"
							data-testid="harpoon-mode-per-position"
							aria-pressed={harpoonPerPosition}
							class="border-l border-surface-500/35 px-2 py-0.5 font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-primary-500 {harpoonPerPosition
								? 'bg-primary-500 text-white'
								: 'text-dim-70 hover:text-surface-900 dark:hover:text-surface-50'}"
							on:click={() => handleHarpoonMode(true)}
						>
							Per position
						</button>
					</div>
				{/if}
			</div>

			{#if !perPositionActive}
				<!-- Single shared wordlist selector (broadside & harpoon One for all) -->
				<!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
				<div on:click|stopPropagation>
					<button
						bind:this={triggerEls.shared}
						type="button"
						data-testid="wordlist-shared-trigger"
						aria-label="Select shared wordlist"
						aria-haspopup="dialog"
						aria-expanded={openPicker === "shared"}
						class="input flex h-8 w-full items-center justify-between gap-2 px-2.5 text-left text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-primary-500"
						on:click={() => togglePicker("shared")}
					>
						<span class="truncate font-mono {sharedWordlist ? '' : 'text-dim-55'}">
							{sharedWordlist || "Select wordlist…"}
						</span>
						<ChevronDown size={13} class="flex-none text-dim-60" />
					</button>
				</div>
			{:else if positions.length === 0}
				<div
					data-testid="armory-positions-empty"
					class="border border-dashed border-surface-500/35 p-3 text-center text-xs text-dim-65"
				>
					No payload positions yet.
					<button
						type="button"
						data-testid="armory-pick-parameters"
						class="ml-1 font-medium text-primary-600 underline hover:text-primary-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500 dark:text-primary-400"
						on:click={onPickParameters}
					>
						Pick parameters
					</button>
				</div>
			{:else}
				<div class="flex items-center justify-between gap-2 text-2xs text-dim-70">
					<span class="tabular-nums">
						{positions.length} payload {positions.length === 1 ? "position" : "positions"}
					</span>
					<!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
					<div on:click|stopPropagation>
						<button
							bind:this={triggerEls["fill-all"]}
							type="button"
							data-testid="wordlist-set-all-trigger"
							aria-haspopup="dialog"
							aria-expanded={openPicker === "fill-all"}
							class="font-medium text-primary-600 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500 dark:text-primary-400"
							on:click={() => togglePicker("fill-all")}
						>
							Set all ▾
						</button>
					</div>
				</div>

				<div class="divide-y divide-surface-500/20 border border-surface-500/30" data-testid="armory-position-list">
					{#each positions as pos (pos.index)}
						{@const assigned = assignedFor(pos.index)}
						<!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
						<div
							data-testid="position-row-{pos.index}"
							class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-2.5 py-2 hover:bg-surface-200/40 dark:hover:bg-surface-800/50"
							on:mouseenter={() => hoverPos(pos)}
							on:mouseleave={() => onHoverPosition([])}
							on:click|stopPropagation
						>
							<button
								type="button"
								data-testid="position-reveal-{pos.index}"
								class="min-w-0 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500"
								title="Scroll to #{pos.index} ({pos.location}) in Request editor"
								on:focus={() => hoverPos(pos)}
								on:blur={() => onHoverPosition([])}
								on:click={() => onRevealPosition(pos)}
							>
								<div class="flex items-center gap-1.5 text-xs">
									<span class="flex-none bg-amber-500/20 px-1 font-mono text-3xs font-bold tabular-nums text-amber-700 dark:text-amber-300">
										#{pos.index}
									</span>
									<span class="truncate font-medium">{pos.location}</span>
								</div>
								<div class="mt-0.5 truncate font-mono text-2xs text-dim-55">
									"{shortVal(pos.fallback)}"
								</div>
							</button>

							<button
								bind:this={triggerEls[String(pos.index)]}
								type="button"
								data-testid="wordlist-pos-trigger-{pos.index}"
								aria-label="Wordlist for position #{pos.index} ({pos.location})"
								aria-haspopup="dialog"
								aria-expanded={openPicker === pos.index}
								class="flex h-7 max-w-[9.5rem] items-center gap-1.5 border px-2 font-mono text-2xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-primary-500 {assigned
									? 'border-surface-500/35 bg-surface-50 hover:bg-surface-200/60 dark:bg-surface-800 dark:hover:bg-surface-700'
									: 'border-error-500/60 text-error-600 hover:bg-error-500/10 dark:text-error-400'}"
								on:click={() => togglePicker(pos.index)}
							>
								<span class="truncate">{assigned || "Pick…"}</span>
								<ChevronDown size={11} class="flex-none text-dim-60" />
							</button>
						</div>
					{/each}
				</div>
			{/if}
		</div>

		<!-- Compact square summary strip (Positions & Wordlists sent only; no line-count estimate) -->
		<div
			data-testid="armory-run-summary"
			class="space-y-1 border border-surface-500/25 bg-surface-100/60 p-2.5 text-xs dark:bg-surface-900/50"
		>
			<div class="flex items-center justify-between gap-2">
				<span class="text-dim-65">Positions</span>
				<span class="font-mono font-semibold tabular-nums" data-testid="armory-summary-positions">
					{positions.length}
				</span>
			</div>
			<div class="flex items-center justify-between gap-2">
				<span class="text-dim-65">Wordlists sent</span>
				<span
					class="font-mono font-semibold tabular-nums {perPositionActive && positions.length > 0 && wire.missingCount > 0
						? 'text-error-600 dark:text-error-400'
						: ''}"
					data-testid="armory-summary-wordlists"
				>
					{#if perPositionActive && positions.length > 0 && wire.missingCount > 0}
						{assignedCount}/{positions.length}
					{:else}
						{wire.wireWordlists.length}{wire.collapsed ? " (shared)" : ""}
					{/if}
				</span>
			</div>
		</div>
	</div>

	<div class="flex-none space-y-2 border-t border-surface-500/30 bg-surface-50 p-3 dark:bg-surface-900">
		<p
			data-testid="armory-validation-error"
			class="min-h-4 text-xs {validationError.includes('requires exactly one wordlist') ||
			validationError.includes('updated Marasi service')
				? 'text-primary-600 dark:text-primary-400'
				: 'text-error-500'}"
			class:hidden={!validationError}
			aria-live="polite"
		>
			{validationError}
		</p>
		<button type="button" class="btn btn-sm w-full {primary}" disabled={blocked} on:click={onLaunch}>
			<Rocket size={14} class="mr-1.5" /> Launch
		</button>
		<button type="button" class="btn btn-sm w-full {neutral}" disabled={blocked} on:click={onDraft}>
			Save as draft
		</button>
	</div>
</div>

{#if !onOpenPicker && openPicker !== null && activeMeta}
	<WordlistPicker
		{wordlists}
		selected={activeMeta.selected}
		defaultLabel={activeMeta.defaultLabel}
		allowClear={activeMeta.allowClear}
		clearLabel={activeMeta.clearLabel}
		title={activeMeta.title}
		anchorEl={activeAnchor}
		on:select={(e) => {
			applyPick(openPicker, e.detail);
			closePicker(true);
		}}
		on:close={() => closePicker(true)}
	/>
{/if}

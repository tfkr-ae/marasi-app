<script>
	// Full-width square bottom sheet for toggling individual parameters in a
	// Mark split-button category on phone widths (`<= 40rem`, mobile only).
	// Positioned above the bottom bar and soft keyboard, registered with
	// `pageSheet` for Android Back / overlay-isolation dismissal, and supports
	// Escape dismissal, focus restoration, and swipe-down closing (`swipeToClose.js`).
	import { createEventDispatcher, onDestroy, onMount } from "svelte";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { Check, X } from "lucide-svelte";
	import SegmentedControl from "../components/SegmentedControl.svelte";
	import { primaryVariant } from "../launchpad/format.js";
	import { pageSheet } from "../overlayIsolation.js";
	import { shortValue } from "./templateParameters.js";

	export let group;
	export let onAdd = () => {};
	export let onToggle = () => {};

	const dispatch = createEventDispatcher();
	let subMode = "primary";
	let lastGroupId = null;
	let sheetEl;
	let previousFocus = null;

	$: if (group?.id !== lastGroupId) {
		lastGroupId = group?.id ?? null;
		subMode = "primary";
	}
	$: primary = primaryVariant($modeCurrent);
	$: shownCategory = group?.secondary && subMode === "secondary" ? group.secondary : group?.primary ?? null;
	$: unmarkedCount = shownCategory ? shownCategory.items.filter((p) => !p.marked).length : 0;

	onMount(() => {
		previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		sheetEl?.focus?.({ preventScroll: true });
	});

	onDestroy(() => {
		if (
			previousFocus?.isConnected &&
			(!document.activeElement ||
				document.activeElement === document.body ||
				sheetEl?.contains(document.activeElement))
		) {
			previousFocus.focus({ preventScroll: true });
		}
	});

	function close() {
		dispatch("close");
	}

	function handleWindowKeydown(event) {
		if (event.key !== "Escape") return;
		event.preventDefault();
		event.stopPropagation();
		close();
	}
</script>

<svelte:window on:keydown|capture={handleWindowKeydown} />

{#if group && shownCategory}
	<div class="armory-sheet-layer fixed inset-x-0 z-[60] flex items-end">
		<!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
		<div
			class="absolute inset-0 bg-black/45"
			data-sheet-backdrop
			data-testid="mark-group-sheet-backdrop"
			on:click={close}
		></div>
		<!-- svelte-ignore a11y-click-events-have-key-events a11y-no-noninteractive-element-interactions -->
		<div
			bind:this={sheetEl}
			role="dialog"
			aria-modal="true"
			aria-label="{group.label} parameters"
			tabindex="-1"
			data-testid="mark-group-sheet"
			use:pageSheet={close}
			class="armory-sheet relative flex w-full flex-col overscroll-contain border-t border-surface-500/40 bg-surface-50 shadow-2xl focus:outline-none dark:bg-surface-800"
			on:click|stopPropagation
		>
			<div class="flex flex-none items-center justify-between gap-2 border-b border-surface-500/25 px-3 py-2">
				<span class="min-w-0 truncate text-xs font-bold">{group.label}</span>
				<div class="flex flex-none items-center gap-2">
					{#if group.secondary}
						<SegmentedControl
							label="{group.label} mode"
							size="bar"
							options={[
								{ value: "primary", label: group.primaryTab },
								{ value: "secondary", label: group.secondaryTab },
							]}
							value={subMode}
							onPick={(next) => (subMode = next)}
						/>
					{/if}
					<button
						type="button"
						class="p-1 text-dim-70 hover:bg-surface-200 hover:text-surface-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500 dark:hover:bg-surface-700 dark:hover:text-surface-50"
						aria-label="Close {group.label} parameters"
						on:click={close}
					>
						<X size={14} aria-hidden="true" />
					</button>
				</div>
			</div>

			<div class="min-h-0 flex-1 divide-y divide-surface-500/15 overflow-y-auto overscroll-contain p-1">
				{#each shownCategory.items as param (param.id)}
					<button
						type="button"
						aria-pressed={param.marked}
						class="flex w-full items-center gap-2.5 px-2.5 py-2 text-left text-xs hover:bg-surface-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-primary-500 dark:hover:bg-surface-700"
						on:click={() => onToggle(param)}
					>
						<span
							aria-hidden="true"
							class="flex h-4 w-4 flex-none items-center justify-center border {param.marked
								? 'border-amber-500 bg-amber-500 text-white'
								: 'border-surface-500/45'}"
						>
							{#if param.marked}<Check size={11} aria-hidden="true" />{/if}
						</span>
						<span class="min-w-0 flex-1 truncate font-mono font-medium">{param.name}</span>
						{#if param.positionIndex !== null}
							<span class="flex-none bg-amber-500/20 px-1 font-mono text-3xs font-bold tabular-nums text-amber-700 dark:text-amber-300">
								#{param.positionIndex}
							</span>
						{/if}
						<span class="min-w-0 max-w-[8rem] truncate font-mono text-2xs text-dim-55">{shortValue(param.value)}</span>
					</button>
				{/each}
			</div>

			<div class="flex flex-none items-center justify-between gap-2 border-t border-surface-500/25 px-3 py-2.5 text-xs">
				<button
					type="button"
					data-testid="mark-group-sheet-mark-all"
					class="font-semibold text-primary-600 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500 disabled:cursor-not-allowed disabled:text-dim-45 disabled:no-underline dark:text-primary-400"
					disabled={unmarkedCount === 0}
					on:click={() => onAdd(shownCategory.items)}
				>
					Mark all (<span class="tabular-nums">{shownCategory.items.length}</span>)
				</button>
				<button
					type="button"
					data-testid="mark-group-sheet-done"
					class="btn btn-sm h-8 px-3 text-xs {primary}"
					on:click={close}
				>
					Done
				</button>
			</div>
		</div>
	</div>
{/if}

<style>
	.armory-sheet-layer {
		top: var(--keyboard-scroll, 0px);
		bottom: max(var(--bottom-bar-height, 0px), var(--keyboard-height, 0px));
	}
	.armory-sheet {
		max-height: min(72vh, 100%);
		padding-left: var(--safe-left, 0px);
		padding-right: var(--safe-right, 0px);
		padding-bottom: max(0px, var(--safe-bottom, 0px) - var(--keyboard-height, 0px) - var(--keyboard-scroll, 0px));
	}
	:global(html.mobile.has-bottom-bar:not(.has-mobile-fullscreen)) .armory-sheet {
		padding-bottom: 0;
	}
</style>

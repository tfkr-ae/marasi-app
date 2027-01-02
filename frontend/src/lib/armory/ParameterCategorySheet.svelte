<script>
	// Full-width square bottom sheet for toggling individual parameters in a
	// Mark split-button category on phone widths (`<= 40rem`). Registered with
	// `pageSheet` for Android Back / overlay-isolation dismissal, supports
	// Escape dismissal and swipe-down closing (`swipeToClose.js`).
	import { createEventDispatcher } from "svelte";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { Check, X } from "lucide-svelte";
	import { primaryVariant } from "../launchpad/format.js";
	import { pageSheet } from "../overlayIsolation.js";

	export let group;
	export let onAdd = () => {};
	export let onToggle = () => {};

	const dispatch = createEventDispatcher();
	let subMode = "primary";
	let lastGroupId = null;

	$: if (group?.id !== lastGroupId) {
		lastGroupId = group?.id ?? null;
		subMode = "primary";
	}
	$: primary = primaryVariant($modeCurrent);
	$: shownCategory = group?.secondary && subMode === "secondary" ? group.secondary : group?.primary ?? null;
	$: unmarkedCount = shownCategory ? shownCategory.items.filter((p) => !p.marked).length : 0;

	function shortVal(v) {
		if (v === "") return "(empty)";
		return v.length > 24 ? `${v.slice(0, 24)}…` : v;
	}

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
	<div class="fixed inset-0 z-[850] flex items-end">
		<!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
		<div
			class="absolute inset-0 bg-black/45"
			data-sheet-backdrop
			data-testid="mark-group-sheet-backdrop"
			on:click={close}
		></div>
		<!-- svelte-ignore a11y-click-events-have-key-events a11y-no-noninteractive-element-interactions -->
		<div
			role="dialog"
			aria-modal="true"
			aria-label="{group.label} parameters"
			data-testid="mark-group-sheet"
			use:pageSheet={close}
			class="armory-sheet relative flex max-h-[72vh] w-full flex-col border-t border-surface-500/40 bg-surface-50 shadow-2xl dark:bg-surface-800"
			style="padding-bottom: var(--safe-bottom, 0px);"
			on:click|stopPropagation
		>
			<div class="flex flex-none items-center justify-between gap-2 border-b border-surface-500/25 px-3 py-2">
				<span class="truncate text-xs font-bold">{group.label}</span>
				<div class="flex flex-none items-center gap-2">
					{#if group.secondary}
						<div class="inline-flex border border-surface-500/35 text-2xs" role="group" aria-label="{group.label} mode">
							<button
								type="button"
								data-testid="mark-group-sheet-submode-primary"
								aria-pressed={subMode !== "secondary"}
								class="px-2 py-0.5 font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-primary-500 {subMode !== 'secondary'
									? 'bg-primary-500 text-white'
									: 'text-dim-70 hover:bg-surface-200 dark:hover:bg-surface-700'}"
								on:click={() => (subMode = "primary")}
							>
								{group.primaryTab}
							</button>
							<button
								type="button"
								data-testid="mark-group-sheet-submode-secondary"
								aria-pressed={subMode === "secondary"}
								class="border-l border-surface-500/35 px-2 py-0.5 font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-primary-500 {subMode === 'secondary'
									? 'bg-primary-500 text-white'
									: 'text-dim-70 hover:bg-surface-200 dark:hover:bg-surface-700'}"
								on:click={() => (subMode = "secondary")}
							>
								{group.secondaryTab}
							</button>
						</div>
					{/if}
					<button
						type="button"
						class="p-1 text-dim-70 hover:bg-surface-200 hover:text-surface-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500 dark:hover:bg-surface-700 dark:hover:text-surface-50"
						aria-label="Close {group.label} parameters"
						on:click={close}
					>
						<X size={14} />
					</button>
				</div>
			</div>

			<div class="min-h-0 flex-1 divide-y divide-surface-500/15 overflow-y-auto p-1">
				{#each shownCategory.items as param (param.id)}
					<button
						type="button"
						aria-pressed={param.marked}
						class="flex w-full items-center gap-2.5 px-2.5 py-2 text-left text-xs hover:bg-surface-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-1px] focus-visible:outline-primary-500 dark:hover:bg-surface-700"
						on:click={() => onToggle(param)}
					>
						<span
							class="flex h-4 w-4 flex-none items-center justify-center border {param.marked
								? 'border-amber-500 bg-amber-500 text-white'
								: 'border-surface-500/45'}"
						>
							{#if param.marked}<Check size={11} />{/if}
						</span>
						<span class="min-w-0 flex-1 truncate font-mono font-medium">{param.name}</span>
						{#if param.positionIndex !== null}
							<span class="flex-none bg-amber-500/20 px-1 font-mono text-3xs font-bold tabular-nums text-amber-700 dark:text-amber-300">
								#{param.positionIndex}
							</span>
						{/if}
						<span class="max-w-[8rem] truncate font-mono text-2xs text-dim-55">{shortVal(param.value)}</span>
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
					Mark all ({shownCategory.items.length})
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

<script>
	// The Launchpad dock: the shared dock with the launchpad tree. With
	// auto-hide on, focusing the editor collapses it and hovering the strip
	// peeks the tree. The page binds launchpad.toggle-sidebar to toggle().
	import { layoutAreas } from "../../stores/workspaceLayoutStore.js";
	import { Eye, EyeOff } from "lucide-svelte";
	import Dock from "../dock/Dock.svelte";
	import { DOCK } from "../dock/dock.js";
	import { dirtyLaunchpadIds } from "../../stores/launchpadStore";

	export let store;
	/** The tree's search box, focused by the strip's search button. */
	export let searchInput = null;

	// Its width, collapsed state and auto-hide outlast a restart
	// (lib/workspaceLayout.js).
	const dockState = layoutAreas.launchpad_dock;
	$: autoHide = $dockState.autoHide;

	let dock;

	$: dirtyCount = dirtyLaunchpadIds($store).length;
	$: current = $store.launchpads.find((l) => l.ID === $store.selectedLaunchpadId);

	export const expand = (focusSearch = false) => dock?.expand(focusSearch);
	export const toggle = () => dock?.toggle();
	/** Takes a swipe another pane hands over (Dock's pullHandoff). */
	export const pullHandoff = {
		move: (gesture) => dock?.pullHandoff.move(gesture) ?? false,
		end: (gesture) => dock?.pullHandoff.end(gesture),
		cancel: () => dock?.pullHandoff.cancel(),
	};
	/** Call when the request editor gains focus. */
	export function onEditorFocus() {
		if (autoHide) dock?.collapse();
	}
</script>

<Dock
	bind:this={dock}
	state={dockState}
	limits={DOCK}
	stripLabel={current?.Name ?? ""}
	expandLabel="Show launchpads"
	searchLabel="Search launchpads"
	{searchInput}
	peekOnHover={autoHide}
>
	<svelte:fragment slot="strip">
		{#if dirtyCount}
			<span
				class="badge variant-filled-warning px-1.5 py-0 text-3xs"
				title="{dirtyCount} unsaved {dirtyCount === 1 ? 'draft' : 'drafts'}">{dirtyCount}</span
			>
		{/if}
	</svelte:fragment>
	<svelte:fragment slot="header">
		<button
			class="flex min-w-0 items-center gap-1 opacity-70 hover:opacity-100"
			title="Collapse the sidebar when the editor is focused"
			aria-pressed={autoHide}
			on:click={() => dockState.set({ autoHide: !autoHide })}
		>
			{#if autoHide}<EyeOff size={12} />{:else}<Eye size={12} />{/if}
			<span>Auto-hide while editing: {autoHide ? "on" : "off"}</span>
		</button>
	</svelte:fragment>
	<slot />
</Dock>

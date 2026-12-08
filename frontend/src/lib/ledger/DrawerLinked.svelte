<script>
	// A drawer's Linked section: the findings and test cases that list the
	// pair. Nothing shows when there are none. The Ledger's DrawerDetailsContent lists
	// them; the Armory passes `onUnlink`, which adds an unlink button to each.
	// When the Ledger query matched the pair in a finding or test case, the
	// ones it matched carry the lane's colour on their edge and a line of
	// context with the term marked (`match`, linkedMatch in matchedIn.js).
	import { BookCheck, ShieldAlert, X } from "lucide-svelte";
	import { laneOf, linkedMatch } from "./matchedIn.js";

	/** The findings and test cases that list the pair. */
	export let findings = [];
	export let testCases = [];
	/** (kind, target, title), kind "finding" or "test case"; null for no unlink. */
	export let onUnlink = null;
	/** The Ledger query's marks (DrawerEditorPane's `match`), or null. */
	export let match = null;

	// Why a record matched, when the pair matched in its lane.
	const why = (lane, target, match) => (match?.lanes?.[lane] ? linkedMatch(lane, target, match.terms?.[lane]) : null);
	$: rows = [
		...findings.map((target) => ({ kind: "finding", lane: "finding", target, title: target.Title || "Untitled finding", hit: why("finding", target, match) })),
		...testCases.map((target) => ({ kind: "test case", lane: "test_case", target, title: target.Title || "Untitled test case", hit: why("test_case", target, match) })),
	];
	const edge = (lane, hit) => (hit ? `box-shadow: inset 2px 0 0 ${laneOf(lane).color}` : "");
</script>

{#if rows.length}
	<div class="px-3 pb-1 pt-3 text-3xs font-semibold uppercase tracking-wide opacity-50">Linked</div>
	{#each rows as { kind, lane, target, title, hit } (`${kind}-${target.ID}`)}
		{#if onUnlink}
			<div class="drawer-linked group flex flex-none items-center gap-2 py-0.5 pl-3 pr-2">
				{#if kind === "finding"}
					<ShieldAlert size={12} class="flex-none text-error-500" />
				{:else}
					<BookCheck size={12} class="flex-none text-tertiary-500" />
				{/if}
				<span class="min-w-0 flex-1 truncate" {title}>{title}</span>
				<button
					class="flex h-5 w-5 flex-none items-center justify-center opacity-0 hover:bg-surface-200-700-token focus-visible:opacity-70 group-hover:opacity-70"
					title="Unlink"
					aria-label="Unlink from {kind} {title}"
					on:click={() => onUnlink(kind, target, title)}><X size={12} /></button
				>
			</div>
		{:else}
			<div class="drawer-linked flex-none px-3 py-0.5" class:drawer-linked-matched={hit} style={edge(lane, hit)}>
				<div class="flex items-center gap-2" title={kind === "finding" ? "Finding" : "Test case"}>
					{#if kind === "finding"}
						<ShieldAlert size={12} class="flex-none text-error-500" />
					{:else}
						<BookCheck size={12} class="flex-none text-tertiary-500" />
					{/if}<span class="truncate">{title}</span>
				</div>
				{#if hit}
					<p class="drawer-linked-why line-clamp-2 break-words pl-5 text-3xs leading-snug" title="Matched in {hit.label.toLowerCase()}">
						<span class="opacity-50">{hit.label}:</span>
						<span class="opacity-70">{hit.before}</span><mark
							class="rounded-[1px] px-px text-inherit"
							style="background: color-mix(in srgb, {laneOf(lane).color} 38%, transparent)">{hit.match}</mark
						><span class="opacity-70">{hit.after}</span>
					</p>
				{/if}
			</div>
		{/if}
	{/each}
{/if}

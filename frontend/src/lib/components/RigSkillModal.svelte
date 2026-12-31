<script>
	// Modal wrapper for installing or downloading the bundled marasi-rig-ui
	// agent skill from Workshop → Rigs or ⌘K.
	import { getModalStore } from "@skeletonlabs/skeleton";
	import { X } from "lucide-svelte";
	import RigSkillPanel from "../extensions/RigSkillPanel.svelte";
	import { RIG_SKILL_NAME } from "../extensions/rigSkill.js";

	export let parent;
	$: void parent;
	const modalStore = getModalStore();

	function closeModal() {
		modalStore.close();
	}
</script>

{#if $modalStore[0]}
	<div
		class="card w-modal max-h-[85vh] space-y-3 overflow-y-auto overscroll-contain rounded-0 p-4 text-sm text-surface-900-50-token shadow-xl"
		data-testid="rig-skill-modal"
	>
		<header class="flex items-center justify-between gap-2">
			<div>
				<h2 class="text-base font-bold text-balance">{$modalStore[0].title ?? "Rig Interface Skill"}</h2>
				<p class="text-2xs text-dim-70">
					Install the bundled <span class="font-mono" translate="no">{RIG_SKILL_NAME}</span> skill for coding agents.
				</p>
			</div>
			<button
				type="button"
				class="grid h-8 w-8 flex-none place-items-center hover:bg-surface-500/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
				aria-label="Close"
				on:click={closeModal}
			>
				<X size={16} aria-hidden="true" />
			</button>
		</header>

		<RigSkillPanel inModal={true} onClose={closeModal} />
	</div>
{/if}

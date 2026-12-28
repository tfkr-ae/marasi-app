<script>
	// The actions the extension declares: the project's run from here, and
	// the others name the menu that holds them.
	import { getModalStore, getToastStore, modeCurrent } from "@skeletonlabs/skeleton";
	import { Play } from "lucide-svelte";
	import { primaryVariant } from "../../launchpad/format.js";
	import { runExtensionAction } from "../actions.js";
	import Section from "./Section.svelte";

	export let ext;

	const toastStore = getToastStore();
	const modalStore = getModalStore();
	const MENUS = { pair: "Request menu", finding: "Finding menu", test_case: "Test case menu" };
	$: actions = ext.manifest?.actions ?? [];
	// The ids of the actions running from here.
	let running = [];

	async function run(action) {
		const { id, name, digest } = ext;
		running = [...running, action.id];
		await runExtensionAction({ extension: { id, name, digest }, action }, null, { toastStore, modalStore });
		running = running.filter((other) => other !== action.id);
	}
</script>

{#if actions.length}
	<Section title="Actions">
		<ul class="divide-y divide-surface-500/20" data-testid="extension-actions">
			{#each actions as action (action.id)}
				<li class="flex min-h-[2.5rem] items-center gap-3 py-1">
					<span class="min-w-0 flex-1 break-words">{action.label}</span>
					{#if action.on === "project"}
						<button
							type="button"
							class="btn btn-sm flex-none {primaryVariant($modeCurrent)}"
							aria-label="Run {action.label}"
							disabled={ext.status !== "enabled" || running.includes(action.id)}
							on:click={() => run(action)}
						>
							<span class="btn-content"><Play size={12} class="mr-1" aria-hidden="true" />Run</span>
						</button>
					{:else}
						<span class="flex-none text-2xs text-dim-60">{MENUS[action.on]}</span>
					{/if}
				</li>
			{/each}
		</ul>
	</Section>
{/if}

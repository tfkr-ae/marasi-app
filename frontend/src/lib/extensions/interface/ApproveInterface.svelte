<script>
	// Asks whether an interface may run on this device, on its own page, so an
	// interface that isn't on screen asks nothing yet. Its extension runs
	// either way. InterfacePage runs it once it is approved.
	import { getToastStore, modeCurrent } from "@skeletonlabs/skeleton";
	import { neutralVariant, primaryVariant } from "../../launchpad/format.js";
	import { phoneWidth } from "../../platform.js";
	import { toastError } from "../../toasts.js";
	import InterfaceFacts from "../InterfaceFacts.svelte";
	import PermissionList from "../PermissionList.svelte";
	import Section from "../sections/Section.svelte";

	/** The interface, from extensionInterfaces. */
	export let entry;
	/** The permissions approved here before for this extension, or null. */
	export let before;
	export let onApprove;
	export let onDecline;
	/** An action that gives it the focus when a button that was pressed led here. */
	export let takeFocus;

	const toastStore = getToastStore();
	let busy = false;
	async function approve() {
		busy = true;
		try {
			await onApprove();
		} catch (err) {
			console.error("Approving an interface failed:", err);
			toastError(toastStore, "Not approved");
		}
		busy = false;
	}
	$: button = $phoneWidth ? "h-10 flex-1" : "";
</script>

<div class="flex h-full overflow-auto p-4" data-testid="approve-interface">
	<section use:takeFocus tabindex="-1" class="card m-auto w-full max-w-lg outline-none" aria-label="Approve {entry.name}'s interface">
		<header class="border-b border-surface-500/30 p-4">
			<h2 class="break-words text-base font-bold">Approve {entry.name}'s interface?</h2>
			<p class="break-all font-mono text-2xs leading-4 text-dim-60">{entry.packageId}</p>
		</header>
		<div class="space-y-5 p-4">
			<Section level={3} title="What it can do">
				<PermissionList permissions={entry.permissions} replaced={before} opens />
			</Section>
			<InterfaceFacts {entry} />
		</div>
		<footer class="flex justify-end gap-2 border-t border-surface-500/30 p-4">
			<button type="button" class="btn btn-sm {neutralVariant($modeCurrent)} {button}" disabled={busy} on:click={onDecline}>Not now</button>
			<button type="button" class="btn btn-sm {primaryVariant($modeCurrent)} {button}" disabled={busy} on:click={approve}>Approve and open</button>
		</footer>
	</section>
</div>

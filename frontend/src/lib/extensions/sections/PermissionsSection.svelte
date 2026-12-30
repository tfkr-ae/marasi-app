<script>
	import { getModalStore, getToastStore } from "@skeletonlabs/skeleton";
	import { rigTrustStore } from "../../../stores/rigTrustStore.js";
	import { toastDone } from "../../toasts.js";
	import PermissionList from "../PermissionList.svelte";
	import { canRevokeRig, revokeApprovalPrompt, toastRevokeRefusal } from "../trust.js";
	import Section from "./Section.svelte";

	export let ext;

	const modalStore = getModalStore();
	const toastStore = getToastStore();
	$: revoking = Boolean(ext?.digest && $rigTrustStore.revoking[ext.digest]);

	function confirmRevoke() {
		const { digest, name } = ext;
		modalStore.trigger(
			revokeApprovalPrompt({
				kind: "package",
				label: name,
				onConfirm: async () => {
					try {
						await rigTrustStore.revoke(digest);
						toastDone(toastStore, `Revoked approval for ${name}`);
					} catch (err) {
						toastRevokeRefusal(toastStore, err);
					}
				},
			}),
		);
	}
</script>

<Section title="Permissions">
	<svelte:fragment slot="end">
		{#if canRevokeRig(ext)}
			<button
				type="button"
				class="text-dim-60 underline underline-offset-2 hover:text-current disabled:no-underline"
				data-testid="revoke-rig-approval"
				disabled={revoking}
				on:click={confirmRevoke}>{revoking ? "Revoking…" : "Revoke approval"}</button
			>
		{/if}
	</svelte:fragment>
	{#if ext.status === "error" && !ext.permissions.length}
		<!-- A package Marasi can't read lists none, whatever it asks for. -->
		<p class="text-dim-60">Unknown</p>
	{:else}
		<PermissionList permissions={ext.permissions} />
	{/if}
</Section>

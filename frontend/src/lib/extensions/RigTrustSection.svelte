<script>
	// Settings → Rigging: this machine's approved rig package versions and
	// Checkpoint scripts. Approvals belong to the connected Marasi instance
	// machine and apply to every project opened on it.
	import { getModalStore, getToastStore, modeCurrent } from "@skeletonlabs/skeleton";
	import { onMount } from "svelte";
	import { checkpointScriptDigest } from "../../stores/checkpointStore.js";
	import { extensionsStore } from "../../stores/extensionsStore.js";
	import { rigTrustStore } from "../../stores/rigTrustStore.js";
	import { neutralVariant } from "../launchpad/format.js";
	import { isSuperseded } from "../service/errors.js";
	import { toastDone, toastError } from "../toasts.js";
	import PermissionList from "./PermissionList.svelte";
	import {
		approvedDate,
		matchingInstalledRigs,
		revokeApprovalPrompt,
		shortDigest,
		toastRevokeRefusal,
	} from "./trust.js";

	/** Extra top margin when the iOS Rig interfaces row sits above. */
	export let spaced = false;

	const modalStore = getModalStore();
	const toastStore = getToastStore();
	$: neutral = neutralVariant($modeCurrent);

	onMount(() => {
		rigTrustStore.open().catch((err) => {
			if (!isSuperseded(err)) toastError(toastStore, "Failed to read approvals", err);
		});
		return rigTrustStore.close;
	});

	let retrying = false;

	async function retry() {
		if (retrying) return;
		retrying = true;
		try {
			await rigTrustStore.load();
		} catch (err) {
			if (!isSuperseded(err)) toastError(toastStore, "Failed to read approvals", err);
		} finally {
			retrying = false;
		}
	}

	function confirmRevokePackage(pkg) {
		modalStore.trigger(
			revokeApprovalPrompt({
				kind: "package",
				label: pkg.packageId,
				onConfirm: async () => {
					try {
						await rigTrustStore.revoke(pkg.digest);
						toastDone(toastStore, `Revoked approval for ${pkg.packageId}`);
					} catch (err) {
						toastRevokeRefusal(toastStore, err);
					}
				},
			}),
		);
	}

	function confirmRevokeCheckpoint(script) {
		modalStore.trigger(
			revokeApprovalPrompt({
				kind: "checkpoint",
				onConfirm: async () => {
					try {
						await rigTrustStore.revoke(script.digest);
						toastDone(toastStore, "Revoked Checkpoint script approval");
					} catch (err) {
						toastRevokeRefusal(toastStore, err);
					}
				},
			}),
		);
	}
</script>

<div class="space-y-5 {spaced ? 'mt-6' : 'mt-3'}" data-testid="settings-rig-trust">
	<div>
		<h4 class="text-sm font-bold">Approvals</h4>
		<p class="text-xs text-dim-70">
			Approved rig versions and Checkpoint scripts on this Marasi machine. Approvals apply to every project opened on it.
		</p>
	</div>

	{#if !$rigTrustStore.loaded && !$rigTrustStore.failed}
		<p class="text-xs text-dim-60" role="status">Loading approvals…</p>
	{:else if $rigTrustStore.failed && !$rigTrustStore.loaded}
		<div class="flex flex-wrap items-center gap-3 text-xs" role="alert">
			<p class="text-dim-70">Couldn't read approvals.</p>
			<button type="button" class="btn btn-sm {neutral}" disabled={retrying} on:click={retry}
				>{retrying ? "Retrying…" : "Retry"}</button
			>
		</div>
	{:else}
		<section class="space-y-2" aria-labelledby="trusted-rigs-heading" data-testid="trusted-packages">
			<div class="flex items-baseline gap-2">
				<h5 id="trusted-rigs-heading" class="text-xs font-bold uppercase tracking-wider text-dim-60">Approved rigs</h5>
				<span class="text-2xs tabular-nums text-dim-60">{$rigTrustStore.packages.length}</span>
			</div>
			{#if $rigTrustStore.packages.length}
				<ul class="divide-y divide-surface-300 border border-surface-300 dark:divide-surface-600 dark:border-surface-600">
					{#each $rigTrustStore.packages as pkg (pkg.digest)}
						{@const matches = matchingInstalledRigs(pkg.digest, $extensionsStore.installed)}
						{@const busy = Boolean($rigTrustStore.revoking[pkg.digest])}
						{@const date = approvedDate(pkg.approvedAt)}
						<li class="space-y-2 p-3" data-testid="trusted-package" data-digest={pkg.digest}>
							<div class="flex flex-wrap items-start justify-between gap-3">
								<div class="min-w-0 flex-1">
									<div class="flex flex-wrap items-center gap-2">
										<span class="break-all font-mono text-xs font-bold" translate="no">{pkg.packageId}</span>
										{#if matches.length}
											<span
												class="badge variant-soft px-1.5 py-0.5 text-3xs"
												title={matches.map((m) => m.name).join(", ")}>In this project</span
											>
										{/if}
									</div>
									<p class="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-2xs text-dim-60">
										<span class="font-mono" title={pkg.digest} translate="no">{shortDigest(pkg.digest)}</span>
										{#if date}
											<span aria-hidden="true">·</span>
											<span class="tabular-nums" title={pkg.approvedAt}>Approved {date}</span>
										{/if}
									</p>
								</div>
								<button
									type="button"
									class="btn btn-sm flex-none {neutral}"
									disabled={busy}
									data-testid="revoke-package-approval"
									aria-label="Revoke approval for {pkg.packageId} ({shortDigest(pkg.digest)})"
									on:click={() => confirmRevokePackage(pkg)}>{busy ? "Revoking…" : "Revoke"}</button
								>
							</div>
							{#if pkg.permissions.length}
								<div class="border-t border-surface-500/20 pt-1">
									<PermissionList permissions={pkg.permissions} />
								</div>
							{:else}
								<p class="text-2xs text-dim-60">No permissions</p>
							{/if}
						</li>
					{/each}
				</ul>
			{:else}
				<p class="text-xs text-dim-60">No approved rigs on this machine.</p>
			{/if}
		</section>

		<section class="space-y-2" aria-labelledby="trusted-checkpoint-heading" data-testid="trusted-checkpoint-scripts">
			<div class="flex items-baseline gap-2">
				<h5 id="trusted-checkpoint-heading" class="text-xs font-bold uppercase tracking-wider text-dim-60">Checkpoint scripts</h5>
				<span class="text-2xs tabular-nums text-dim-60">{$rigTrustStore.checkpointScripts.length}</span>
			</div>
			{#if $rigTrustStore.checkpointScripts.length}
				<ul class="divide-y divide-surface-300 border border-surface-300 dark:divide-surface-600 dark:border-surface-600">
					{#each $rigTrustStore.checkpointScripts as script (script.digest)}
						{@const busy = Boolean($rigTrustStore.revoking[script.digest])}
						{@const inProject = Boolean($checkpointScriptDigest) && $checkpointScriptDigest === script.digest}
						{@const date = approvedDate(script.approvedAt)}
						<li
							class="flex flex-wrap items-center justify-between gap-3 p-3"
							data-testid="trusted-checkpoint-script"
							data-digest={script.digest}
						>
							<div class="min-w-0 flex-1">
								<div class="flex flex-wrap items-center gap-2">
									<span class="break-all font-mono text-xs font-bold" title={script.digest} translate="no">{shortDigest(script.digest)}</span>
									{#if inProject}
										<span class="badge variant-soft px-1.5 py-0.5 text-3xs">In this project</span>
									{/if}
								</div>
								{#if date}
									<p class="mt-0.5 text-2xs tabular-nums text-dim-60" title={script.approvedAt}>
										Approved {date}
									</p>
								{/if}
							</div>
							<button
								type="button"
								class="btn btn-sm flex-none {neutral}"
								disabled={busy}
								data-testid="revoke-checkpoint-approval"
								aria-label="Revoke Checkpoint script approval {shortDigest(script.digest)}"
								on:click={() => confirmRevokeCheckpoint(script)}>{busy ? "Revoking…" : "Revoke"}</button
							>
						</li>
					{/each}
				</ul>
			{:else}
				<p class="text-xs text-dim-60">No approved Checkpoint scripts on this machine.</p>
			{/if}
		</section>
	{/if}
</div>

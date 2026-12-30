<script>
	// The running Marasi isn't the release this app was made with
	// (connectionStore's cliMismatch, lib/connection/carried.js
	// serviceCLIMismatch). Shown on the start screen before the first load,
	// every launch while they differ. Local, where this platform carries the
	// CLI: Install puts it in place and restarts the instance on its project
	// (Go's InstallCarriedCLI, then RestartLocalInstance), after a confirm
	// when another program started it. A remote older on the
	// same channel: Update installs its channel's latest through the control
	// API and restarts it (lib/connection/remoteUpdate.js). Continue loads the
	// project on the running version. With startFailed, the installed CLI
	// couldn't start Local (failedStartMismatch): nothing runs, so Install
	// needs no confirm and there is nothing to continue with.
	import { get } from "svelte/store";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { neutralButton, primaryButton } from "../launchpad/format.js";
	import { connectionStore } from "../../stores/connectionStore.js";
	import { localCLIStore } from "../../stores/localCLIStore.js";
	import { serviceUpdateStore } from "../../stores/serviceUpdateStore.js";
	import { errorText } from "./manage.js";
	import { updateThenRestart } from "./remoteUpdate.js";

	export let mismatch;
	export let startFailed = false;

	let confirming = false;
	let busy = "";
	let problem = "";

	$: primary = primaryButton($modeCurrent);
	$: neutral = neutralButton($modeCurrent);
	$: name = $connectionStore.connection.name;
	// A remote updates itself only when its control API can (not a dev build).
	$: canUpdate = mismatch.canUpdate && $serviceUpdateStore.supported !== false && !$serviceUpdateStore.development;
	// The restart the Update asked for failed or isn't supported.
	$: if (busy === "Restarting…" && !$connectionStore.restarting && $connectionStore.restartError) {
		busy = "";
		problem = $connectionStore.restartError;
	}
	$: if (busy === "Restarting…" && !$connectionStore.restartSupported) {
		busy = "";
		problem = `Updated. Restart ${name} to finish.`;
	}

	async function install() {
		if (!startFailed && !$connectionStore.owned && !confirming) {
			confirming = true;
			return;
		}
		busy = "Installing…";
		problem = "";
		try {
			const outcome = await localCLIStore.installCarried({
				// Before the first load the instance restarts through Go, then
				// the connection begins again.
				connectionState: { ...$connectionStore, restartSupported: false },
				connectionId: $connectionStore.connection.id,
				retryConnection: () => connectionStore.retry(),
			});
			if (!outcome.ok) problem = outcome.text;
		} catch (err) {
			problem = errorText(err);
		} finally {
			busy = "";
			confirming = false;
		}
	}

	async function update() {
		busy = "Checking…";
		problem = "";
		try {
			const outcome = await updateThenRestart({
				update: { ...serviceUpdateStore, state: () => get(serviceUpdateStore) },
				restart: () => connectionStore.confirmRestart(),
				onStep: (step) => (busy = step === "installing" ? "Updating…" : "Restarting…"),
			});
			if (!outcome.ok) {
				busy = "";
				problem = outcome.text;
			}
		} catch (err) {
			busy = "";
			problem = errorText(err);
		}
	}
</script>

<div class="space-y-2 text-xs text-center" data-testid="cli-mismatch">
	<p>
		{mismatch.remote ? `${name} runs` : ""} Marasi {mismatch.running}{mismatch.remote ? "." : startFailed ? " is installed." : " is running."} This app
		{mismatch.canInstall ? "includes" : "expects"} {mismatch.carried}.
	</p>
	{#if confirming}
		<p class="opacity-70" data-testid="cli-mismatch-confirm">
			Another program started it. Its project reopens in the new instance.
		</p>
	{/if}
	<div class="flex justify-center gap-2">
		{#if mismatch.canInstall}
			<button type="button" class={primary} disabled={!!busy} on:click={install} data-testid="cli-mismatch-install">
				{busy || (confirming ? "Install & restart" : `Install ${mismatch.carried}`)}
			</button>
		{:else if mismatch.remote && canUpdate}
			<button type="button" class={primary} disabled={!!busy} on:click={update} data-testid="cli-mismatch-update">
				{busy || `Update ${name}`}
			</button>
		{/if}
		{#if confirming}
			<button type="button" class={neutral} disabled={!!busy} on:click={() => (confirming = false)}>Cancel</button>
		{:else if !startFailed}
			<button
				type="button"
				class={neutral}
				disabled={!!busy}
				on:click={() => connectionStore.keepServiceVersion()}
				data-testid="cli-mismatch-continue"
			>
				Continue with {mismatch.running}
			</button>
		{/if}
	</div>
	{#if problem}
		<p class="bg-error-500/10 px-2 py-1 break-words" role="alert">{problem}</p>
	{/if}
</div>

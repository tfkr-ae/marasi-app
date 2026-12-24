<script>
	// Home's capture checklist (capture.js), in place of the figures until the
	// project's first pair: the listener, a client on it, then the pair. Each
	// step does its own work; the numbers are the order they happen in.
	import { createEventDispatcher } from "svelte";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { Check, Copy, Download, Play } from "lucide-svelte";
	import { CERT_URL } from "../browserView.js";
	import { neutralVariant, primaryVariant } from "../launchpad/format.js";
	import ChromeButton from "./ChromeButton.svelte";
	/** captureChecklist's answer. */
	export let checklist;
	export let listenerBusy = false;
	export let chromeProfiles = [];
	/** A phone starts no Chrome. */
	export let mobile = false;
	const dispatch = createEventDispatcher();

	const size = "btn btn-sm text-xs !px-3 !py-1.5 gap-1.5 whitespace-nowrap";
	$: primary = `${size} ${primaryVariant($modeCurrent)}`;
	$: neutral = `${size} ${neutralVariant($modeCurrent)}`;
	$: done = [checklist.listening, checklist.captured, checklist.captured];
	$: current = done.indexOf(false);
</script>

<section data-testid="capture-checklist" aria-labelledby="capture-title">
	<h3 id="capture-title" class="mb-2 text-sm font-bold">Capture</h3>
	<ol class="card bg-surface-100-500-token text-xs text-surface-900-50-token">
		<li class="step" data-testid="capture-listener" data-done={done[0]} aria-current={current === 0 ? "step" : undefined}>
			<span class="mark" class:done={done[0]} class:current={current === 0}>
				{#if done[0]}<Check size={14} aria-hidden="true" /><span class="sr-only">Done</span>{:else}1{/if}
			</span>
			<div class="body listener">
				<h4 class="font-bold">{checklist.listening ? "Listener is on" : "Listener is off"}</h4>
				{#if !checklist.listening}
					<button type="button" class={primary} aria-label="Start Listener" disabled={listenerBusy} on:click={() => dispatch("startListener")}>
						<Play size={14} aria-hidden="true" /><span>Start</span>
					</button>
				{/if}
			</div>
		</li>
		<li class="step" data-testid="capture-client" data-done={done[1]} aria-current={current === 1 ? "step" : undefined}>
			<span class="mark" class:done={done[1]} class:current={current === 1}>
				{#if done[1]}<Check size={14} aria-hidden="true" /><span class="sr-only">Done</span>{:else}2{/if}
			</span>
			<div class="body">
				<h4 class="font-bold">Connect a client</h4>
				{#if !mobile}
					<div class="way">
						<div class="min-w-0 flex-1">
							<p>Chrome</p>
							<p class="text-2xs text-dim-70">Own profile, no certificate to install</p>
						</div>
						<ChromeButton profiles={chromeProfiles} disabled={!checklist.listening} on:start={(e) => dispatch("startChrome", e.detail)} />
					</div>
				{/if}
				<p class="mt-3">{mobile ? "Set its proxy" : "Another client"}</p>
				<p class="text-2xs text-dim-70">{mobile ? "Then trust the certificate for HTTPS" : "Set its proxy, then trust the certificate for HTTPS"}</p>
				<dl>
					<div class="way">
						<dt class="text-dim-70">Proxy</dt>
						<dd>
							<span class="break-all font-mono text-2xs" data-testid="capture-proxy" translate="no">{checklist.proxy ?? "—"}</span>
							{#if checklist.remoteOnly}<span class="block text-2xs text-dim-70">From the service's machine only</span>{/if}
						</dd>
						<dd class="actions">
							<button
								type="button"
								class={neutral}
								disabled={!checklist.proxy}
								aria-label="Copy the proxy address"
								on:click={() => dispatch("copyProxy", checklist.proxy)}><Copy size={14} aria-hidden="true" /><span>Copy</span></button
							>
						</dd>
					</div>
					<div class="way">
						<dt class="text-dim-70">Certificate</dt>
						<dd><span class="break-all font-mono text-2xs" data-testid="capture-certificate" translate="no">{CERT_URL}</span></dd>
						<dd class="actions">
							<button type="button" class={neutral} aria-label="Copy the certificate URL" on:click={() => dispatch("copyCertificateURL", CERT_URL)}
								><Copy size={14} aria-hidden="true" /><span>Copy</span></button
							>
							<button type="button" class={neutral} aria-label="Download Certificate" on:click={() => dispatch("downloadCertificate")}
								><Download size={14} aria-hidden="true" /><span>Download</span></button
							>
						</dd>
					</div>
				</dl>
			</div>
		</li>
		<li class="step" data-testid="capture-pair" data-done={done[2]} aria-current={current === 2 ? "step" : undefined}>
			<span class="mark" class:done={done[2]} class:current={current === 2}>
				{#if done[2]}<Check size={14} aria-hidden="true" /><span class="sr-only">Done</span>{:else}3{/if}
			</span>
			<div class="body" role="status">
				<h4 class="font-bold">{checklist.captured ? "First pair captured" : "First pair"}</h4>
				{#if !checklist.captured}<p class="mt-0.5 text-2xs text-dim-70">No traffic yet</p>{/if}
			</div>
		</li>
	</ol>
</section>

<style>
	.step {
		display: flex;
		align-items: flex-start;
		gap: 0.75rem;
		padding: 0.75rem;
	}
	.step + .step {
		border-top: 1px solid rgb(var(--color-surface-300));
	}
	:global(.dark) .step + .step {
		border-top-color: rgb(var(--color-surface-500));
	}
	.body {
		flex: 1;
		min-width: 0;
		padding-top: 0.25rem;
	}
	.listener {
		display: flex;
		justify-content: space-between;
		max-width: 34rem;
	}
	.mark {
		display: grid;
		place-items: center;
		flex: none;
		width: 1.5rem;
		height: 1.5rem;
		font-weight: 700;
		background: rgb(var(--color-surface-500) / 0.12);
	}
	:global(.dark) .mark {
		background: rgb(var(--color-surface-50) / 0.12);
	}
	/* The step to do next is where the researcher is: Anchor Red. */
	.mark.current {
		background: rgb(var(--color-primary-700));
		color: rgb(var(--color-primary-50));
	}
	.mark.done {
		background: rgb(var(--color-success-800));
		color: rgb(var(--color-success-50));
	}
	/* A way to connect: its actions stay near it on a wide window. */
	.way {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 0.75rem;
		max-width: 34rem;
		margin-top: 0.5rem;
	}
	dt {
		flex: none;
		width: 5rem;
	}
	dd {
		flex: 1 1 8rem;
		min-width: 0;
	}
	dd.actions {
		display: flex;
		flex: none;
		gap: 0.5rem;
	}
	/* A phone puts every way's actions on their own line, not only the long ones. */
	@media (max-width: 40rem) {
		dd.actions {
			flex-basis: 100%;
		}
	}
</style>

<script>
	// A phone's Target pane, left of Request while Advanced is on: the Target
	// strip's settings as a form. A field's problem takes the free end of its
	// label's line, so nothing moves.
	import SendField from "./SendField.svelte";
	import { hostOf } from "./sending.js";

	export let store;
	export let launchpadId;
	export let draft;
	/** sendOf's settings. */
	export let send;
	/** sendProblemOf's { field, text }, or null. */
	export let problem = null;
	/** This Marasi is too old for launch targets. */
	export let needsUpdate = false;

	const line = "mb-1.5 flex items-baseline justify-between gap-2";
	const label = "text-3xs font-semibold uppercase tracking-wider text-dim-60";
	const wrong = "whitespace-nowrap text-2xs text-error-500";
	const field = "input h-9 w-full rounded-none px-2";

	$: host = hostOf(draft?.raw);
	$: targetProblem = problem?.field === "target" ? problem.text : "";
	$: sniProblem = problem?.field === "sni" ? problem.text : "";

	let targetField;
	export const focus = () => targetField?.focus();
</script>

<div class="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto bg-surface-50 p-3 text-xs dark:bg-surface-900">
	{#if needsUpdate}
		<p role="status">Marasi needs an update</p>
	{:else}
		<section>
			<div class={line}>
				<h3 class={label}>To</h3>
				<span class={wrong} role="status">{targetProblem}</span>
			</div>
			<SendField
				bind:this={targetField}
				class="{field} {targetProblem ? '!border-error-500 text-error-500' : ''}"
				label="Target host and port"
				placeholder={host || "host:port"}
				invalid={!!targetProblem}
				value={send.target}
				onInput={(text) => store.setTarget(launchpadId, text)}
			/>
			<p class="mt-1 text-2xs text-dim-60">{send.target.trim() ? "Host stays as written" : "Follows the Host"}</p>
		</section>
		{#if draft?.useHttps}
			<section>
				<div class={line}>
					<h3 class={label}>SNI</h3>
					<span class={wrong} role="status">{sniProblem}</span>
				</div>
				<SendField
					class="{field} {sniProblem ? '!border-error-500 text-error-500' : ''}"
					label="SNI"
					placeholder="Target's host"
					invalid={!!sniProblem}
					value={send.sni}
					onInput={(sni) => store.setSend(launchpadId, { sni })}
				/>
			</section>
		{/if}
	{/if}
</div>

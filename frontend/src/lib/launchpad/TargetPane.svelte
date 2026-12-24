<script>
	// A phone's Target pane, left of Request while Advanced is on: the Target
	// strip's settings as a form. A field's problem takes the free end of its
	// label's line, so nothing moves.
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import SegmentedControl from "../components/SegmentedControl.svelte";
	import SendField from "./SendField.svelte";
	import { primaryVariant } from "./format.js";
	import { hostOf, readTime } from "./sending.js";

	export let store;
	export let launchpadId;
	export let draft;
	/** sendOf's settings. */
	export let send;
	/** sendProblemOf's { field, text }, or null. */
	export let problem = null;
	/** This Marasi is too old for launch targets. */
	export let needsUpdate = false;
	/** How the open entry was sent (howText), and what takes that for the draft: null while the draft goes out the same way. */
	export let sent = null;
	export let onUse = null;

	const line = "mb-1.5 flex items-baseline justify-between gap-2";
	const label = "text-3xs font-semibold uppercase tracking-wider text-dim-60";
	const wrong = "whitespace-nowrap text-2xs text-error-500";
	const field = "input h-9 w-full rounded-none px-2";

	$: host = hostOf(draft?.raw);
	$: targetProblem = problem?.field === "target" ? problem.text : "";
	$: sniProblem = problem?.field === "sni" ? problem.text : "";

	$: alpnProblem = problem?.field === "alpn" ? problem.text : "";

	const READS = [
		{ value: "auto", label: "Auto", title: "Until it settles" },
		{ value: "timed", label: "Timed", title: "For a set time" },
		{ value: "none", label: "Don't", title: "Only write" },
	];
	const WAITS = { auto: "", timed: "1000", none: "0" };
	$: read = send.wait === "" ? "auto" : send.wait === "0" ? "none" : "timed";
	// Empty or 0 on the way to another time isn't Auto or Don't: those are
	// picked above.
	function typeWait(text) {
		const ms = readTime(text);
		if (Number(ms)) store.setSend(launchpadId, { wait: ms });
		return ms;
	}

	let targetField;
	export const focus = () => targetField?.focus();
</script>

<div class="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto bg-surface-50 p-3 text-xs dark:bg-surface-900">
	{#if needsUpdate}
		<p role="status">Marasi needs an update</p>
	{:else}
		{#if onUse}
			<section class="lp-target-sent">
				<div class={line}><h3 class={label}>This entry was sent</h3></div>
				<p class="select-text break-words font-mono leading-5">{sent}</p>
				<button type="button" class="lp-use btn btn-sm mt-2 h-9 w-full !text-xs {primaryVariant($modeCurrent)}" on:click={onUse}>Use</button>
			</section>
		{/if}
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
		{#if draft?.useHttps && send.raw}
			<section>
				<div class={line}>
					<h3 class={label}>ALPN</h3>
					<span class={wrong} role="status">{alpnProblem}</span>
				</div>
				<SendField
					class="{field} {alpnProblem ? '!border-error-500 text-error-500' : ''}"
					label="ALPN"
					placeholder="http/1.1"
					invalid={!!alpnProblem}
					value={send.alpn}
					onInput={(alpn) => store.setSend(launchpadId, { alpn })}
				/>
				<p class="mt-1 text-2xs text-dim-60">h2,http/1.1 in order, or none</p>
			</section>
		{/if}
		{#if send.raw}
			<section>
				<div class={line}><h3 class={label}>Read the reply</h3></div>
				<SegmentedControl
					size="wide"
					label="Read the reply"
					options={READS}
					value={read}
					onPick={(pick) => store.setSend(launchpadId, { wait: WAITS[pick] })}
				/>
				{#if read === "timed"}
					<div class="mt-2 flex items-center gap-2">
						<SendField class="{field} !w-24 text-right" label="Read the reply for, in ms" inputmode="numeric" value={send.wait} onInput={typeWait} />
						<span class="text-dim-60">ms</span>
					</div>
				{/if}
			</section>
		{/if}
	{/if}
</div>

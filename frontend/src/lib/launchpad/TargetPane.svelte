<script>
	// A phone's Target pane, left of Request while Advanced is on: the Target
	// strip's settings as a form. A field's problem takes the free end of its
	// label's line, so nothing moves. How the open entry was sent stays while
	// there is something to say: only Use comes and goes, in a place of its
	// own. Over holds the launch connections, which the desktop has in its
	// sidebar. Connect stays at the pane's foot, whatever is above it.
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import ConnectButton from "./ConnectButton.svelte";
	import ConnectionDot from "./ConnectionDot.svelte";
	import ConnectionList from "./ConnectionList.svelte";
	import SegmentedControl from "../components/SegmentedControl.svelte";
	import SendField from "./SendField.svelte";
	import { addressOf, alpnText, isOpen, isOwnName, kindText, stateText } from "./connections.js";
	import { primaryVariant } from "./format.js";
	import { hostOf, readTime } from "./sending.js";

	export let store;
	export let launchpadId;
	export let draft;
	/** sendOf's settings. */
	export let send;
	/** sendProblemOf's { field, text }, or null. */
	export let problem = null;
	/** connectionOf's, whose own target takes the settings' place, or null. */
	export let connection = null;
	/** The store's lists: state.connections and state.connecting. */
	export let connections = [];
	export let connecting = [];
	/** connectProblemOf's { field, text }, or null. */
	export let connectProblem = null;
	/** { connect, reconnect, disconnect }, each with its toasts. */
	export let connectionActions;
	/** This Marasi is too old for launch targets. */
	export let needsUpdate = false;
	/** How the open entry was sent (howText), or null, and what takes that for the draft: null while the draft goes out the same way. */
	export let sent = null;
	export let onUse = null;

	const line = "mb-1.5 flex items-baseline justify-between gap-2";
	const label = "text-3xs font-semibold uppercase tracking-wider text-dim-60";
	const wrong = "whitespace-nowrap text-2xs text-error-500";
	const field = "input h-9 w-full rounded-none px-2";

	$: host = hostOf(draft?.raw);
	$: targetProblem = problem?.field === "target" ? problem.text : "";
	$: connectionWrong = problem?.field === "connection" && isOpen(connection) ? problem.text : "";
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
		{#if sent}
			<section class="lp-target-sent">
				<div class={line}><h3 class={label}>This entry was sent</h3></div>
				<div class="flex items-center gap-3">
					<p class="min-w-0 flex-1 select-text break-words font-mono leading-5">{sent}</p>
					<button type="button" class="lp-use btn btn-sm h-9 flex-none !text-xs {primaryVariant($modeCurrent)} {onUse ? '' : 'invisible'}" on:click={onUse}>Use</button>
				</div>
			</section>
		{/if}
		{#if connection}
			<section class="lp-target-connection">
				<div class={line}>
					<h3 class={label}>To</h3>
					<span class={wrong} role="status">{connectionWrong}</span>
				</div>
				<div class="flex min-h-[2.25rem] items-center gap-2 font-mono">
					<ConnectionDot {connection} /><span class="min-w-0 break-all">{connection.Name}</span>
				</div>
				<p class="mt-1 text-2xs {isOpen(connection) ? 'text-dim-60' : 'text-error-500'}">
					{[isOwnName(connection) && addressOf(connection), stateText(connection), kindText(connection)].filter(Boolean).join(" · ")}
				</p>
			</section>
			{#if connection.SNI}
				<section>
					<div class={line}><h3 class={label}>SNI</h3></div>
					<p class="flex min-h-[2.25rem] items-center break-all font-mono">{connection.SNI}</p>
				</section>
			{/if}
			{#if alpnText(connection)}
				<section>
					<div class={line}><h3 class={label}>ALPN</h3></div>
					<p class="flex min-h-[2.25rem] items-center break-all font-mono">{alpnText(connection)}</p>
				</section>
			{/if}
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
		<section>
			<div class={line}><h3 class={label}>Over</h3></div>
			<div class="-mx-3">
				<button
					type="button"
					class="flex w-full items-center gap-2 border-l-2 py-3 pl-2.5 pr-3 text-left {connection ? 'border-transparent hover:bg-surface-500/10' : 'border-primary-500 bg-primary-500/20'}"
					aria-pressed={!connection}
					on:click={() => store.useConnection(launchpadId, null)}
					><span class="h-2 w-2 flex-none"></span>New for each launch</button
				>
				<ConnectionList wide {store} {launchpadId} {connections} {connecting} current={connection?.ID ?? null} actions={connectionActions} />
			</div>
		</section>
	{/if}
</div>
{#if !needsUpdate}
	<div class="flex-none border-t border-surface-500/30 bg-surface-50 p-3 dark:bg-surface-900">
		<ConnectButton
			class="btn btn-sm h-9 w-full !text-xs {primaryVariant($modeCurrent)}"
			{launchpadId}
			{connection}
			{connecting}
			problem={connectProblem}
			actions={connectionActions}
		/>
	</div>
{/if}

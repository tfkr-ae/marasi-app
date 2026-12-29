<script>
	// Calm inline review banner shown when the open project has an untrusted
	// active Bench hook (`status === "untrusted_pending"`). Displays the hook's
	// name, digest, and code preview without executing any Lua until the user
	// explicitly clicks Trust & Attach (or Detach to discard).
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { ChevronDown, ChevronRight, ShieldAlert } from "lucide-svelte";
	import { neutralVariant, primaryVariant } from "../launchpad/format.js";

	export let hook;
	export let busy = false;
	export let onTrustAndAttach = () => {};
	export let onDetach = () => {};

	let showCode = false;
	let activeAction = "";
	$: if (!busy) activeAction = "";
	$: shortDigest = hook?.codeDigest ? hook.codeDigest.slice(0, 12) : "";
	$: primary = primaryVariant($modeCurrent);
	$: neutral = neutralVariant($modeCurrent);

	function clickDetach() {
		activeAction = "detach";
		onDetach();
	}

	function clickTrust() {
		activeAction = "trust";
		onTrustAndAttach();
	}
</script>

{#if hook?.status === "untrusted_pending"}
	<div
		class="flex-none border-b border-surface-500/30 bg-warning-500/20 px-3 py-2 text-xs"
		role="region"
		aria-label="Untrusted Bench hook review"
		data-testid="workshop-pending-hook-banner"
	>
		<div class="flex flex-wrap items-center gap-2">
			<div class="flex min-w-0 flex-1 items-start gap-2" style="flex: 1 1 16rem">
				<ShieldAlert size={15} class="mt-0.5 flex-none text-warning-800 dark:text-warning-400" aria-hidden="true" />
				<div class="min-w-0 flex-1">
					<p class="font-semibold text-warning-800 dark:text-warning-400">
						Bench hook &ldquo;{hook.snippetName || "Unnamed hook"}&rdquo; pending trust &middot; not running
					</p>
					<div class="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-2xs text-dim-70">
						{#if shortDigest}
							<span class="font-mono">sha256:{shortDigest}</span>
						{/if}
						{#if hook.code}
							<button
								type="button"
								class="inline-flex items-center gap-0.5 font-semibold underline hover:text-current"
								aria-expanded={showCode}
								aria-controls="workshop-pending-code"
								on:click={() => (showCode = !showCode)}
							>
								{#if showCode}<ChevronDown size={12} aria-hidden="true" />{:else}<ChevronRight size={12} aria-hidden="true" />{/if}
								{showCode ? "Hide code" : "Inspect code"}
							</button>
						{/if}
					</div>
				</div>
			</div>
			<div class="ml-auto flex flex-none flex-wrap items-center justify-end gap-2">
				<button
					type="button"
					class="btn btn-sm {neutral}"
					disabled={busy}
					data-testid="workshop-pending-detach"
					on:click={clickDetach}
				>
					{busy && activeAction === "detach" ? "Detaching…" : "Detach"}
				</button>
				<button
					type="button"
					class="btn btn-sm {primary}"
					disabled={busy}
					data-testid="workshop-pending-trust"
					on:click={clickTrust}
				>
					{busy && activeAction === "trust" ? "Attaching…" : "Trust & Attach"}
				</button>
			</div>
		</div>
		{#if showCode && hook.code}
			<pre
				id="workshop-pending-code"
				class="mt-2 max-h-48 overflow-auto overscroll-contain border border-surface-500/30 bg-surface-50 p-2 font-mono text-2xs whitespace-pre-wrap break-words dark:bg-surface-900"
				data-testid="workshop-pending-code"
			>{hook.code}</pre>
		{/if}
	</div>
{/if}

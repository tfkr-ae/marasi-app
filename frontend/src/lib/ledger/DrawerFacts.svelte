<script>
	// The facts at the top of a drawer's details column: method, status,
	// timing and protocol; host and path on one line; content type and size. The Ledger's
	// DrawerDetailsContent (left rail / mobile sidebar) and the Armory's ArmoryDrawerRail both show it; `prefix`
	// names its classes (`<prefix>-drawer-facts`, `<prefix>-drawer-url`).
	import { statusClass } from "../launchpad/format.js";
	import { oneLine } from "../oneLine.js";
	import { tlsWarnings } from "./originTls.js";
	import { TLS_ICONS } from "./tlsIcons.js";
	import { formatSize, protocolText, protocolTitle, statusText } from "./table.js";

	/** The pair's table row. */
	export let pair;
	export let timing = "";
	/** "ledger" or "armory". */
	export let prefix = "ledger";

	$: hasResponse = Number(pair.StatusCode) > 0;
</script>

<div class="{prefix}-drawer-facts flex-none space-y-0.5 px-3 py-2 font-mono text-2xs leading-4">
	<div class="flex flex-wrap gap-x-2">
		<b>{pair.Method ?? ""}</b>
		<span class={statusClass(pair.StatusCode)}>{hasResponse ? statusText(pair.StatusCode) : "pending"}</span>
		{#if timing}<span class="opacity-60">{timing}</span>{/if}
		{#if protocolText(pair)}<span class="opacity-60" title={protocolTitle(pair)}>{protocolText(pair)}</span>{/if}
	</div>
	<!-- One line; the whole URL is in the tooltip. -->
	<div class="{prefix}-drawer-url truncate" title="{pair.Host ?? ''}{pair.Path ?? ''}">
		<span class="opacity-70">{oneLine(pair.Host)}</span>{oneLine(pair.Path)}
	</div>
	<div class="opacity-60">
		{pair.ContentType || (hasResponse ? "no content type" : "no response yet")}{formatSize(pair.Length)
			? ` · ${formatSize(pair.Length)}`
			: ""}
	</div>
	{#each tlsWarnings(pair.Metadata) as warning (warning.id)}
		<div class="{prefix}-drawer-tls flex items-start gap-1 text-warning-800 dark:text-warning-400" data-warning={warning.id} title={warning.detail}>
			<svelte:component this={TLS_ICONS[warning.id]} size={11} class="mt-[3px] flex-none" />
			<span>{warning.label}</span>
		</div>
	{/each}
</div>

<script context="module">
    const extLogDateFormat = new Intl.DateTimeFormat(undefined, {
        year: "numeric",
        month: "long",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        timeZoneName: "short",
    });
    const extLogDateCache = new Map();
    function formatExtLogTime(at) {
        if (!at) return "";
        const cached = extLogDateCache.get(at);
        if (cached !== undefined) return cached;
        const formatted = extLogDateFormat.format(new Date(at));
        if (extLogDateCache.size > 4096) extLogDateCache.clear();
        extLogDateCache.set(at, formatted);
        return formatted;
    }
</script>

<script>
    import { onMount } from "svelte";
    import { getDrawerStore } from "@skeletonlabs/skeleton";
    import { X } from "lucide-svelte";
    import { extensionsStore } from "../../stores/extensionsStore.js";
    import { mobile } from "../platform.js";

    const drawerStore = getDrawerStore();

    export let extensionName = "";
    let logs = [];
    // The extension's stored lines, then each extension.log as it prints.
    onMount(() => {
        let stop = () => {};
        let gone = false;
        extensionsStore
            .watchLogs(extensionName, (lines) => (logs = lines))
            .then((stopWatching) => {
                stop = stopWatching;
                if (gone) stop();
            })
            .catch((err) => console.error(`Reading ${extensionName} logs failed:`, err));
        return () => {
            gone = true;
            stop();
        };
    });
</script>
<!-- On iOS the drawer is a full-screen sheet (app.css) with no backdrop
     to tap, so its title row carries a close button. -->
<div class="extension-logs-head relative p-1 text-center text-sm font-bold" class:mobile-logs-head={$mobile}>
    {extensionName} Logs
    {#if $mobile}
        <button
            type="button"
            class="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center opacity-70"
            aria-label="Close"
            on:click={() => drawerStore.close()}><X size={18} aria-hidden="true" /></button
        >
    {/if}
</div>
{#if logs?.length > 0}
    {#each logs as log, i (log.ID ?? `${log.Time}:${i}`)}
        <pre class="ext-log-row pre text-xs p-0 bg-surface-50 text-surface-900 dark:bg-surface-900 dark:text-surface-50">[{formatExtLogTime(log.Time)}] - {log.Text.trim()}</pre>
    {/each}
{:else if $mobile}
    <p class="p-8 text-center text-xs opacity-60">No logs yet</p>
{/if}

<style>
    .ext-log-row {
        content-visibility: auto;
        contain-intrinsic-size: auto 18px;
    }
	/* The mobile layout (html.mobile, lib/platform.js). The selectors are
	   global, as app.css's shared mobile rules are, so they weigh the same
	   against Skeleton's and Tailwind's classes. */
	/* The mobile logs sheet's title row is as tall as a modal header, its close
	   button clear of the status bar's touch area. */
	:global(html.mobile .mobile-logs-head) {
		display: flex;
		height: 3.5rem;
		align-items: center;
		justify-content: center;
		border-bottom: 1px solid rgb(var(--color-surface-500) / 0.3);
	}
</style>

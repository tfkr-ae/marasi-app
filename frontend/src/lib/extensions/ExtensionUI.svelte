<script>
    import { onDestroy } from "svelte";
    import SchemaRenderer from "./Renderer.svelte";
    import { extensionEdits } from "./components/flush.js";
    import { extensionsStore } from "../../stores/extensionsStore.js";

    export let enableSync = false;
    export let extensionData;
    export let schema;
    export let classes = "";

    let syncedName = null;
    function syncName(name) {
        if (!enableSync || !name) return;
        extensionEdits.flush(name);
        extensionsStore
            .sync(name)
            .catch((err) => console.error(`Syncing ${name} failed:`, err));
    }

    $: {
        const nextName = extensionData?.Name ?? null;
        if (syncedName && syncedName !== nextName) syncName(syncedName);
        syncedName = nextName;
    }

    onDestroy(() => {
        syncName(syncedName);
    });
</script>

<div class="extension-wrapper max-w-full {classes}">
    <SchemaRenderer {schema} {extensionData} />
</div>

<style>
    .extension-wrapper {
        contain: layout paint;
    }
</style>

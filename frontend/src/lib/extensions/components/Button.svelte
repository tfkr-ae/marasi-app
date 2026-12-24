<script>
    import { getContext } from "svelte";
    import { getCachedLucideIcon, loadLucideIcons } from "../lucideDynamic.js";
    import { extensionsStore } from "../../../stores/extensionsStore.js";
    import { extensions_ui } from "../../../stores";
    import { resolveBind } from "./utils";

    const inGroup = getContext("ButtonGroup");
    export let extensionData;
    export let value;
    export let classes = "";
    export let icon;
    export let on_click;

    $: finalClasses = inGroup
        ? ""
        : classes && classes !== ""
          ? classes
          : "btn variant-filled-primary";
    let IconComponent = null;
    $: if (icon?.name) {
        const name = icon.name;
        const hit = getCachedLucideIcon(name);
        if (hit) {
            IconComponent = hit;
        } else {
            loadLucideIcons().then((icons) => {
                if (icon?.name === name) IconComponent = icons[name] ?? null;
            });
        }
    } else {
        IconComponent = null;
    }

    $: displayValue = resolveBind($extensions_ui, extensionData, value);

    function handleClick() {
        if (on_click) {
            extensionsStore
                .call(extensionData.Name, on_click)
                .catch((err) => console.error(`Calling ${on_click} on ${extensionData.Name} failed:`, err));
        }
    }
</script>

<button
    on:click={handleClick}
    class={finalClasses}
    type="button"
    aria-label={!displayValue ? (icon?.name || "Action") : undefined}
>
    {#if IconComponent}
        <span aria-hidden="true"><svelte:component this={IconComponent} size={icon?.size} /></span>
    {/if}

    {#if displayValue}
        <span>{displayValue}</span>
    {/if}
</button>

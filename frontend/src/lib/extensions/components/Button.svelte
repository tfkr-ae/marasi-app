<script>
    import { getContext } from "svelte";
    import { getToastStore } from "@skeletonlabs/skeleton";
    import { getCachedLucideIcon, loadLucideIcons } from "../lucideDynamic.js";
    import { luaErrorText } from "../luaError.js";
    import { isSuperseded } from "../../service/errors.js";
    import { toastError } from "../../toasts.js";
    import { extensionsStore } from "../../../stores/extensionsStore.js";
    import { extensions_ui } from "../../../stores";
    import { extensionEdits } from "./flush.js";
    import { resolveBind } from "./utils";

    const inGroup = getContext("ButtonGroup");
    const toastStore = getToastStore();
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
            extensionEdits.flush(extensionData.Name);
            extensionsStore
                .call(extensionData.Name, on_click)
                .catch((err) => {
                    if (isSuperseded(err)) return;
                    console.error(`Calling ${on_click} on ${extensionData.Name} failed:`, err);
                    toastError(toastStore, luaErrorText(err), undefined, { sticky: true });
                });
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

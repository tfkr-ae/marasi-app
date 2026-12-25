<script>
    import { onDestroy, tick } from "svelte";
    import { extensions_ui } from "../../../stores";
    import { extensionEdits } from "./flush.js";
    import { resolveBind, updateBind } from "./utils";

    export let extensionData;
    export let value = { bind: "" };
    export let placeholder = "";
    export let classes =
        "textarea w-full p-2 bg-white dark:bg-surface-700 border-0 ring-0 focus:border-0 focus:ring-0";
    export let disabled = false;
    export let readonly = false;
    export let rows = 5;
    export let cols = 10;

    const DEBOUNCE_MS = 300;

    let timer = null;
    let isTyping = false;

    $: effectiveValue = resolveBind($extensions_ui, extensionData, value) ?? "";

    let localValue = effectiveValue;

    $: if (!isTyping && effectiveValue !== localValue) {
        localValue = effectiveValue;
    }

    function flushPending() {
        if (timer === null) return;
        clearTimeout(timer);
        timer = null;
        updateBind(extensionData, value, localValue);
        isTyping = false;
    }

    let unregisterFlush = () => {};
    $: {
        unregisterFlush();
        unregisterFlush = extensionEdits.register(extensionData?.Name, flushPending);
    }
    onDestroy(() => {
        flushPending();
        unregisterFlush();
    });

    async function handleInput(e) {
        isTyping = true;
        localValue = e.target.value;

        clearTimeout(timer);
        timer = setTimeout(async () => {
            timer = null;
            updateBind(extensionData, value, localValue);

            await tick();
            isTyping = false;
        }, DEBOUNCE_MS);
    }
</script>

<textarea
    {placeholder}
    {disabled}
    {readonly}
    {rows}
    {cols}
    class={classes}
    value={localValue}
    on:input={handleInput}
    on:blur={flushPending}
/>

<script context="module">
    let nextInputId = 0;
</script>

<script>
    import { tick } from "svelte";
    import { extensions_ui } from "../../../stores";
    import { resolveBind, updateBind } from "./utils";
    const DEBOUNCE_MS = 250;
    const inputId = `ext-input-${++nextInputId}`;

    export let extensionData;
    export let value = { bind: "" };
    export let label = "";
    export let placeholder = "";
    export let validation = {};
    export let classes = "flex flex-col w-full";
    export let disabled = false;

    let timer;
    let errorMessage = "";
    let isTyping = false;

    $: effectiveValue = resolveBind($extensions_ui, extensionData, value) ?? "";
    let localValue = effectiveValue;

    $: if (!isTyping && effectiveValue !== localValue) {
        localValue = effectiveValue;
    }

    async function handleInput(e) {
        const node = e.target;
        isTyping = true;
        localValue = node.value;

        errorMessage = !node.checkValidity()
            ? validation.customError || node.validationMessage
            : "";

        clearTimeout(timer);
        timer = setTimeout(async () => {
            const val =
                validation.type === "number"
                    ? localValue === ""
                        ? null
                        : parseFloat(localValue)
                    : localValue;

            updateBind(extensionData, value, val);

            await tick();
            isTyping = false;
        }, DEBOUNCE_MS);
    }
</script>

<div class={classes}>
    {#if label}
        <label for={inputId} class="label-text mb-1 ml-1 text-sm font-medium opacity-80">
            {label}
        </label>
    {/if}

    <input
        id={inputId}
        {placeholder}
        {disabled}
        class="input w-full bg-white dark:bg-surface-700 border-0 ring-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary-500 {errorMessage ? 'input-error' : ''}"
        value={localValue}
        on:input={handleInput}
        {...validation}
    />

    {#if errorMessage}
        <span role="alert" aria-live="polite" class="text-red-500 text-xs mt-1 transition-opacity">
            {errorMessage}
        </span>
    {/if}
</div>

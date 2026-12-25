<script>
    import { onDestroy, tick } from "svelte";
    import CodeMirror from "svelte-codemirror-editor";
    import { editorTheme } from "../../editorTheme.js";
    import { findMemory } from "../../editorFindMemory.js";
    import { modeCurrent } from "@skeletonlabs/skeleton";
    import { editorVim } from "../../editorVimApp.js";
    import { extensions_ui, marasiConfig } from "../../../stores";
    import { extensionEdits } from "./flush.js";
    import { resolveBind, updateBind } from "./utils";
    import { javascript } from "@codemirror/lang-javascript";
    import { httpHighlighting } from "../../httpHighlight.js";

    export let extensionData;
    export let value = { bind: "" };
    export let readonly = false;
    export let placeholder = "Enter code...";
    export let classes = "";
    export let lang = "http";
    export let styles = {
        width: "100%",
        "max-width": "100%",
        height: "5rem",
        "min-height": "100px",
    };

    let timer = null;
    const DEBOUNCE_MS = 50;
    let isTyping = false;

    $: effectiveValue = resolveBind($extensions_ui, extensionData, value) ?? "";

    let localValue = effectiveValue;

    $: if (!isTyping && effectiveValue !== localValue) {
        localValue = effectiveValue;
    }

    $: language = lang === "javascript" ? javascript() : undefined;
    $: httpExtensions = lang === "javascript" ? [] : httpHighlighting({ mode: $marasiConfig?.SyntaxMode });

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

    async function handleChange(event) {
        isTyping = true;
        localValue = event.detail;

        clearTimeout(timer);
        timer = setTimeout(async () => {
            timer = null;
            updateBind(extensionData, value, localValue);
            await tick();
            isTyping = false;
        }, DEBOUNCE_MS);
    }
</script>

<CodeMirror
    value={localValue}
    class={"text-xs " + classes}
    theme={editorTheme($modeCurrent)}
    extensions={[...httpExtensions, ...($marasiConfig?.VimEnabled ? editorVim() : []), ...findMemory(`extension:${extensionData?.Name ?? ""}:${value?.bind ?? ""}`)]}
    lang={language}
    {readonly}
    {placeholder}
    styles={{
        "&": styles,
    }}
    on:change={handleChange}
/>

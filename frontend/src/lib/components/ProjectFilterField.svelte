<script>
    // Projects' filter field, on the desktop header and the phone toolbar.
    // Not focused on mobile: a focused field asks for the keyboard.
    import { Search } from "lucide-svelte";
    import { mobile } from "../platform.js";

    export let value = "";
    export let placeholder = "Filter";
    export let phone = false;
    export let autofocus = false;

    function focus(node) {
        if (!autofocus || $mobile) return;
        const timer = setTimeout(() => node.focus(), 10);
        return { destroy: () => clearTimeout(timer) };
    }
</script>

<label class="field-box flex items-center gap-2 dark:bg-surface-700 {phone ? 'px-3 h-10 flex-1 min-w-0' : 'px-2 h-8 w-64 max-w-full'}">
    <Search size={phone ? 15 : 14} class="opacity-50 shrink-0" />
    <input class="bg-transparent border-0 ring-0 focus:ring-0 p-0 w-full {phone ? 'text-base' : 'text-sm'}"
           type="search"
           name="project-filter"
           aria-label="Filter projects"
           autocomplete="off"
           autocorrect="off"
           autocapitalize="off"
           spellcheck="false"
           {placeholder}
           use:focus
           bind:value />
</label>

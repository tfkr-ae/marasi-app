<script>
    // Projects' name field for a rename, on the desktop row and the phone
    // row: the typed name, checked as Marasi will (`check`, renameCheck in
    // stores/projectNames.js), and the reason it's refused. Enter saves, and
    // the arrows stay in the field rather than moving the selection.
    // `phone` sizes it for touch and shows the clean name when it's fine.
    import { createEventDispatcher, onMount } from "svelte";

    /** The typed name. */
    export let value = "";
    /** renameCheck's answer for `value`. */
    export let check = null;
    /** The project's current name. */
    export let name;
    export let phone = false;

    const dispatch = createEventDispatcher();
    let input;
    onMount(() => input?.select());

    function keydown(event) {
        if (event.key === "Enter") {
            event.preventDefault();
            event.stopPropagation();
            dispatch("save");
        } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.stopPropagation();
        }
    }
</script>

<input bind:this={input}
       class="input rounded-none w-full {phone ? 'h-10 px-2 text-base' : 'h-7 py-0 px-1 text-sm'} {check?.error ? 'input-error' : ''}"
       type="text"
       name="project-name"
       aria-label="New name for {name}"
       aria-invalid={!!check?.error}
       autocomplete="off"
       autocorrect="off"
       autocapitalize="off"
       spellcheck="false"
       bind:value
       on:keydown={keydown}
       on:blur
       on:click|stopPropagation
       on:dblclick|stopPropagation />
{#if phone}
    <div class="flex items-center gap-2 mt-2">
        <span class="text-xs flex-1 min-w-0 truncate {check?.error ? 'text-error-500' : 'opacity-60'}" data-testid="rename-error">{check?.error ?? `${check?.name ?? ""}.marasi`}</span>
        <slot />
    </div>
{:else if check?.error}
    <div class="text-xs text-error-500 mt-0.5" data-testid="rename-error">{check.error}</div>
{/if}

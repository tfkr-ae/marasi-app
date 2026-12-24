<script>
    // Projects at phone width: a row's ⋯ opens this action sheet from the
    // bottom, with the project's details and its actions. It renders on
    // <body> (the mobile sheet CSS stretches every child of a contents
    // modal) above the bottom bar. A swipe down closes it past the app's own
    // sheet thresholds (swipeToClose.js) and springs back short of them; a
    // tap on its scrim closes it too. Closing it leaves Projects open.
    import { createEventDispatcher } from "svelte";
    import { fade, fly } from "svelte/transition";
    import { modeCurrent } from "@skeletonlabs/skeleton";
    import { Clipboard, Copy, Pencil, Trash2 } from "lucide-svelte";
    import { closesAt, slideOutMs, SPRING_MS } from "../swipeToClose.js";
    import { neutralVariant, primaryVariant } from "../launchpad/format.js";

    /** The project row whose actions are shown (projectRows). */
    export let row;
    /** Whether Delete is asking for its confirm. */
    export let confirming = false;
    export let busy = false;

    const dispatch = createEventDispatcher();
    const close = () => dispatch("close");

    $: actions = row.actions;
    $: why = (action) => (action?.disabled && row.open ? "Open now" : action?.reason);

    function portal(node) {
        document.body.appendChild(node);
        return { destroy: () => node.remove() };
    }

    let scrim;
    function swipeDown(node) {
        let drag = null;
        let frameId = 0;
        const set = (dy, height, ms = 0) => {
            node.style.transition = ms ? `transform ${ms}ms cubic-bezier(0.2, 0.8, 0.2, 1)` : "none";
            node.style.transform = dy ? `translateY(${dy}px)` : "";
            if (scrim) {
                scrim.style.transition = ms ? `opacity ${ms}ms` : "none";
                scrim.style.opacity = String(Math.max(0, 1 - dy / Math.max(1, height)));
            }
        };
        const attachMove = () => {
            node.addEventListener("touchmove", move, { passive: false });
            node.addEventListener("touchend", end);
            node.addEventListener("touchcancel", end);
        };
        const detachMove = () => {
            node.removeEventListener("touchmove", move);
            node.removeEventListener("touchend", end);
            node.removeEventListener("touchcancel", end);
        };
        const start = (event) => {
            if (event.touches.length !== 1) {
                drag = null;
                detachMove();
                return;
            }
            drag = { y: event.touches[0].clientY, t: event.timeStamp, dy: 0, v: 0, height: node.offsetHeight || 1 };
            attachMove();
        };
        const move = (event) => {
            if (!drag) return;
            const dy = Math.max(0, event.touches[0].clientY - drag.y);
            drag.v = (dy - drag.dy) / Math.max(1, event.timeStamp - drag.t);
            drag.dy = dy;
            drag.t = event.timeStamp;
            if (dy > 0) event.preventDefault();
            if (!frameId) {
                frameId = requestAnimationFrame(() => {
                    frameId = 0;
                    if (drag) set(drag.dy, drag.height);
                });
            }
        };
        const end = () => {
            detachMove();
            if (frameId) {
                cancelAnimationFrame(frameId);
                frameId = 0;
            }
            if (!drag) return;
            const { dy, v, height } = drag;
            drag = null;
            if (closesAt(dy, v)) {
                const ms = slideOutMs(height - dy, v);
                set(height, height, ms);
                setTimeout(close, ms);
            } else set(0, height, SPRING_MS);
        };
        node.addEventListener("touchstart", start, { passive: true });
        return {
            destroy() {
                if (frameId) cancelAnimationFrame(frameId);
                node.removeEventListener("touchstart", start);
                detachMove();
            },
        };
    }
</script>

<div use:portal class="project-sheet-layer">
    <!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
    <div class="project-sheet-scrim" bind:this={scrim} data-testid="project-sheet-scrim" in:fade={{ duration: 150 }} on:click={close}></div>
    <div class="project-sheet" role="dialog" aria-label="{row.project.name} actions" data-testid="project-sheet"
         use:swipeDown in:fly={{ y: 320, duration: 220 }}>
        <div class="project-sheet-grabber" aria-hidden="true"></div>
        <div class="px-4 pt-2 pb-3 border-b border-surface-500/20">
            <div class="font-bold truncate">{row.project.name}</div>
            <div class="text-xs opacity-60 mt-1">{row.size} · {row.pairs} requests · {row.changed}</div>
            <div class="text-xs opacity-50 break-all mt-0.5">{row.project.path}</div>
        </div>
        {#if confirming}
            <div class="p-4 space-y-3">
                <div class="text-sm">Delete {row.project.name} and its {row.size}? This can't be undone.</div>
                <button type="button" class="btn w-full h-11 {primaryVariant($modeCurrent)}"
                        data-testid="project-delete-confirm-button"
                        disabled={busy}
                        on:click={() => dispatch("delete")}>Delete</button>
                <button type="button" class="btn w-full h-11 {neutralVariant($modeCurrent)}"
                        data-testid="project-keep"
                        on:click={() => (confirming = false)}>Keep</button>
            </div>
        {:else}
            <ul class="py-1">
                {#if actions.rename}
                    <li><button type="button" class="sheet-action" disabled={actions.rename.disabled || busy} on:click={() => dispatch("rename")}>
                        <Pencil size={16} aria-hidden="true" />Rename{#if why(actions.rename)}<span class="sheet-why">{why(actions.rename)}</span>{/if}
                    </button></li>
                {/if}
                {#if actions.duplicate}
                    <li><button type="button" class="sheet-action" disabled={actions.duplicate.disabled || busy} on:click={() => dispatch("duplicate")}>
                        <Copy size={16} aria-hidden="true" />Duplicate
                    </button></li>
                {/if}
                <li><button type="button" class="sheet-action" on:click={() => dispatch("copy")}><Clipboard size={16} aria-hidden="true" />Copy Path</button></li>
                {#if actions.delete}
                    <li><button type="button" class="sheet-action text-error-600 dark:text-error-400" data-testid="project-delete"
                                disabled={actions.delete.disabled || busy} on:click={() => (confirming = true)}>
                        <Trash2 size={16} aria-hidden="true" />Delete{#if why(actions.delete)}<span class="sheet-why">{why(actions.delete)}</span>{/if}
                    </button></li>
                {/if}
            </ul>
            <div class="px-4 pb-4 pt-1">
                <button type="button" class="btn w-full h-11 {primaryVariant($modeCurrent)}"
                        disabled={actions.open.disabled || busy}
                        on:click={() => dispatch("open")}>{row.open ? "Open now" : `Open ${row.project.name}`}</button>
            </div>
        {/if}
    </div>
</div>

<style>
    /* Above the bottom bar (BottomBar.svelte, z-index 1001) and the modal. */
    .project-sheet-scrim {
        position: fixed;
        inset: 0;
        background: rgb(0 0 0 / 0.35);
        z-index: 2147483000;
    }
    .project-sheet {
        position: fixed;
        left: 0;
        right: 0;
        bottom: 0;
        z-index: 2147483001;
        max-height: 85vh;
        overflow-y: auto;
        overscroll-behavior: contain;
        background: rgb(var(--color-surface-50));
        color: rgb(var(--color-surface-900));
        padding-bottom: var(--safe-bottom, 0px);
        box-shadow: 0 -8px 24px rgb(0 0 0 / 0.25);
        touch-action: none;
        font-size: 0.875rem;
    }
    :global(html.dark) .project-sheet {
        background: rgb(var(--color-surface-800));
        color: rgb(var(--color-surface-50));
    }
    .project-sheet-grabber {
        width: 36px;
        height: 4px;
        margin: 8px auto 0;
        background: rgb(var(--color-surface-500) / 0.4);
    }
    .sheet-action {
        display: flex;
        align-items: center;
        gap: 12px;
        width: 100%;
        min-height: 48px;
        padding: 0 1rem;
        text-align: left;
        font-size: 0.9375rem;
    }
    .sheet-action:active {
        background: rgb(var(--color-surface-500) / 0.15);
    }
    .sheet-action:disabled {
        opacity: 0.35;
    }
    .sheet-why {
        margin-left: auto;
        font-size: 0.75rem;
    }
</style>

<script>
    import { getCachedLucideIcon, loadLucideIcons } from "../lucideDynamic.js";

    export let svg;
    export let icon;
    export let size = 24;
    export let classes = "";

    let safeSvg = "";
    let svgSeq = 0;
    let svgLoading = false;
    $: if (svg) {
        const seq = ++svgSeq;
        const raw = svg;
        svgLoading = true;
        import("dompurify")
            .then(({ default: DOMPurify }) => {
                if (seq !== svgSeq) return;
                safeSvg = DOMPurify.sanitize(raw, {
                    USE_PROFILES: { svg: true, svgFilters: true },
                });
                svgLoading = false;
            })
            .catch(() => {
                if (seq === svgSeq) svgLoading = false;
            });
    } else {
        svgSeq++;
        safeSvg = "";
        svgLoading = false;
    }

    let IconComponent = null;
    let iconLoading = false;
    $: if (icon) {
        const hit = getCachedLucideIcon(icon);
        if (hit) {
            IconComponent = hit;
            iconLoading = false;
        } else {
            const wanted = icon;
            iconLoading = true;
            loadLucideIcons()
                .then((icons) => {
                    if (icon !== wanted) return;
                    IconComponent = icons[wanted] ?? null;
                    iconLoading = false;
                })
                .catch(() => {
                    if (icon === wanted) iconLoading = false;
                });
        }
    } else {
        IconComponent = null;
        iconLoading = false;
    }
</script>

<div
    class="icon-wrapper inline-flex items-center justify-center {classes}"
    style="width: {size}px; height: {size}px;"
>
    {#if IconComponent}
        <svelte:component this={IconComponent} {size} />
    {:else if safeSvg}
        {@html safeSvg}
    {:else if !iconLoading && !svgLoading}
        <span class="text-xs">?</span>
    {/if}
</div>

<style>
    .icon-wrapper :global(svg) {
        width: 100%;
        height: 100%;
        display: block;
    }
</style>

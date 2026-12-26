<script>
    import { setContext } from "svelte";

    export let classes = "btn-group horizontal variant-filled-primary";

    setContext("ButtonGroup", true);
</script>

<div class={classes}>
    <slot />
</div>

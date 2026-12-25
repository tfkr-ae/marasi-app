<script>
    import { onMount } from "svelte";
    import { interactActivator } from "../../lib/interact.js";

    onMount(() => {
        let active = true;
        const show = () => document.getElementById("interact")?.classList.remove("hidden");
        interactActivator
            .activate()
            .then(() => {
                if (active) show();
            })
            .catch((err) => console.error("Loading Interactsh failed:", err));
        return () => {
            active = false;
            document.getElementById("interact")?.classList.add("hidden");
        };
    });
</script>
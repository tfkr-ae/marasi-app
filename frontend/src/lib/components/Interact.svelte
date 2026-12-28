<script>
	// Interactsh stays loaded and asks its server for callbacks. On a phone an
	// extension's interface closes the network (service/webViewNetwork.js).
	// Interactsh goes on asking, and gets what it missed once that is open
	// again. A page that was still loading then is broken, so it loads again.
	import { onDestroy } from "svelte";
	import { get } from "svelte/store";
	import { webViewNetwork } from "../service/index.js";

	const SRC = "https://app.interactsh.com";
	const { reopened } = webViewNetwork;
	let frame;
	let whole = false;
	let began = get(reopened);

	onDestroy(
		reopened.subscribe((times) => {
			if (!frame || whole || times === began) return;
			began = times;
			frame.src = SRC;
		}),
	);
</script>

<iframe bind:this={frame} id="interact" class="h-full w-full border-0" src={SRC} title="InteractSH" on:load={() => (whole = !webViewNetwork.isClosed())}></iframe>

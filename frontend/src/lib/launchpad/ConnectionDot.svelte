<script>
	// A launch connection's state as a dot: filled while it is open, a ring once it closed.
	import { isOpen, stateText } from "./connections.js";
	export let connection;
</script>

<span
	class="h-2 w-2 flex-none rounded-full {isOpen(connection) ? 'bg-success-500' : 'border border-error-500'}"
	title={stateText(connection)}
></span>

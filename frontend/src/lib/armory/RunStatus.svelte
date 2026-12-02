<script>
	// A run's status as a badge: draft, in progress, paused, complete, failed
	// or cancelled.
	export let status = "draft";
	const CLASS = {
		complete: "variant-filled-success",
		in_progress: "variant-filled-primary",
		paused: "variant-soft-primary",
		failed: "variant-filled-error",
		cancelled: "variant-filled-warning",
	};
</script>

<span class="badge flex-none px-1.5 py-0 text-3xs {CLASS[status] ?? 'variant-soft'}">
	{status.replace("_", " ")}
</span>

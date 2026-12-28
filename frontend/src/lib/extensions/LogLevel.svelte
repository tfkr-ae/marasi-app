<script context="module">
	const TONES = {
		error: "text-error-600 dark:text-error-400",
		warn: "text-warning-800 dark:text-warning-400",
	};
</script>

<script>
	// A log line's level, as a word in its colour.
	export let level;
</script>

<span class="w-10 flex-none text-2xs font-semibold {TONES[level] ?? 'text-dim-60'}">{level.toUpperCase()}</span>

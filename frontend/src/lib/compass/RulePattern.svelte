<script>
	// A scope rule as one URL-shaped pattern (`*.acme.test/static/**`): the
	// parts it sets, readable, with the path in bold so a path on a host
	// rule is never missed. The raw regex shows on hover.
	/** readableRule(rule): {scheme, host, port, path, text, raw} */
	export let pattern;
</script>

<span class="font-mono" title={pattern.raw}>{#if pattern.scheme}<span class="text-dim-60">{pattern.scheme}</span>{/if}{pattern.host}{#if pattern.port}<span class="text-dim-60">{pattern.port}</span>{/if}{#if pattern.path}<span class="font-semibold">{pattern.path}</span>{/if}</span>

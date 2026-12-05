<script>
	// One protobuf schema in a list (the plain schema list, coverage's
	// unused schemas): its name, source and method count. Tapping it
	// forwards `click`; the list opens the schema's detail.
	import { ChevronRight } from "lucide-svelte";
	import { SOURCE_LABELS } from "../../stores/protoSchemaStore.js";
	import { plural } from "../ledger/counts.js";

	/** `{ name, source, methodCount }` */
	export let schema;
</script>

<li class="border-b border-surface-300 last:border-b-0 dark:border-surface-600">
	<button
		type="button"
		class="flex w-full items-center gap-3 px-1 py-2 text-left hover:bg-surface-200 focus:!outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-500 dark:hover:bg-surface-700"
		on:click
	>
		<span class="flex min-w-0 flex-1 flex-col">
			<span class="break-all font-mono text-xs">{schema.name}</span>
			<span class="text-2xs opacity-70">{SOURCE_LABELS[schema.source] ?? schema.source} · {plural(schema.methodCount, "method")}</span>
		</span>
		<ChevronRight size={16} class="shrink-0 opacity-50" />
	</button>
</li>

<script>
	// An interface written in Svelte, for cases/stores.js: only `$`, no glue.
	const view = window.marasi.store("view", { tab: "one", notes: [] }, { persist: true });
	const { error } = view;
	const draft = window.marasi.store("draft", "");
</script>

<p id="tab">{$view.tab}</p>
<p id="notes">{$view.notes.join()}</p>
<p id="error">{$error?.code ?? ""}</p>
<input bind:value={$draft} />
<button on:click={() => (($view.notes = [...$view.notes, $draft]), ($draft = ""))}>Add</button>
<select bind:value={$view.tab}><option>one</option><option>two</option></select>

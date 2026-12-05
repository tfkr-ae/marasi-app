<script>
	// Settings → Protobuf Schemas → Add schema: a protobuf schema (GLOSSARY)
	// from .proto files, a descriptor set, or an origin's reflection service.
	// It replaces the section's content; ProtoSchemasSection shows it. The
	// actions and their refusals are protoSchemaStore's (ADD_KEY); this reads
	// the chosen files and draws the form. On success it dispatches `added`
	// with { name, change }. At phone width its Back link hides, as the
	// section's does: Settings' own steps back.
	import { createEventDispatcher, onMount } from "svelte";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { ChevronLeft, FileCode, Radio, Upload } from "lucide-svelte";
	import { ADD_KEY, protoSchemaStore } from "../../stores/protoSchemaStore.js";
	import { neutralVariant, primaryVariant } from "../launchpad/format.js";
	import { droppedFiles, protoPath, readBase64, readProtoFiles } from "./protoFiles.js";

	const dispatch = createEventDispatcher();
	// A refusal from the last time the pane was open doesn't show again.
	onMount(() => protoSchemaStore.dismiss(ADD_KEY));
	$: primary = primaryVariant($modeCurrent);
	$: neutral = neutralVariant($modeCurrent);

	const TABS = [
		{ id: "proto", label: ".proto files", icon: FileCode },
		{ id: "descriptor", label: "Descriptor set", icon: Upload },
		{ id: "reflection", label: "Reflection", icon: Radio },
	];
	const field = "input h-8 w-full py-1 text-sm";

	let tab = "proto";
	let name = "";
	let origin = "";
	let headers = "";
	// The chosen files: File objects (a dropped folder's carry `path`).
	let files = [];
	let readError = "";
	let dragging = false;
	// The hidden file inputs the drop zone and Choose a folder open.
	let fileInput;
	let folderInput;

	$: state = $protoSchemaStore;
	$: busy = Boolean(state.pending[ADD_KEY]);
	$: refusal = state.errors[ADD_KEY] ?? null;
	$: protoTab = tab === "proto";
	$: ready =
		!busy && (tab === "reflection" ? origin.trim() !== "" : name.trim() !== "" && files.length > 0);

	function choose(tabId) {
		if (tab === tabId) return;
		tab = tabId;
		files = [];
		if (!busy) protoSchemaStore.dismiss(ADD_KEY);
		readError = "";
	}

	// A first file, or a picked folder, names the schema when no name was
	// typed. A folder's other files are left out.
	function take(list) {
		const all = [...list];
		files = protoTab ? all.filter((file) => /\.proto$/i.test(protoPath(file))) : all.slice(0, 1);
		readError = protoTab && all.length && !files.length ? "No .proto files" : "";
		const first = files[0];
		if (!name.trim() && first) {
			const folder = first.webkitRelativePath?.split("/")[0];
			name = folder && first.webkitRelativePath.includes("/") ? folder : first.name.replace(/\.(proto|pb|desc|protoset|binpb|bin)$/i, "");
		}
	}

	async function drop(event) {
		dragging = false;
		take(await droppedFiles(event.dataTransfer));
	}

	function picked(event) {
		take(event.currentTarget.files ?? []);
		event.currentTarget.value = "";
	}

	async function submit() {
		if (!ready) return;
		readError = "";
		let answer;
		if (tab === "reflection") {
			answer = await protoSchemaStore.fetch(origin, name, headers.split("\n"));
		} else if (protoTab) {
			const read = await readProtoFiles(files);
			if (!read.length) {
				readError = "No .proto files";
				return;
			}
			answer = await protoSchemaStore.addFiles(name.trim(), read);
		} else {
			answer = await protoSchemaStore.addDescriptor(name.trim(), await readBase64(files[0]));
		}
		if (answer) dispatch("added", answer);
	}

</script>

<div data-testid="proto-schema-add">
	<button type="button" class="proto-back mb-2 flex items-center gap-1 text-xs text-primary-500" on:click={() => dispatch("back")}>
		<ChevronLeft size={16} />Schemas
	</button>
	<h3 class="mb-3 text-sm font-bold">Add schema</h3>

	<div class="proto-add-tabs" role="tablist" aria-label="Schema source">
		{#each TABS as item (item.id)}
			<button
				type="button"
				role="tab"
				aria-selected={tab === item.id}
				data-testid="proto-add-tab-{item.id}"
				class="btn btn-sm flex-1 gap-1 {tab === item.id ? primary : neutral}"
				on:click={() => choose(item.id)}
			>
				<svelte:component this={item.icon} size={14} />{item.label}
			</button>
		{/each}
	</div>

	<form class="mt-3 flex flex-col gap-3" on:submit|preventDefault={submit}>
		{#if tab === "reflection"}
			<label class="block">
				<span class="text-2xs opacity-70">Origin</span>
				<input
					class="{field} font-mono"
					type="url"
					inputmode="url"
					autocapitalize="off"
					autocorrect="off"
					spellcheck="false"
					placeholder="https://api.example.com"
					data-testid="proto-add-origin"
					bind:value={origin}
				/>
			</label>
		{/if}
		<label class="block">
			<span class="text-2xs opacity-70">Name{tab === "reflection" ? " (optional)" : ""}</span>
			<input
				class="{field} font-mono"
				autocapitalize="off"
				autocorrect="off"
				spellcheck="false"
				placeholder={tab === "reflection" ? "The origin's host" : "payments"}
				data-testid="proto-add-name"
				bind:value={name}
			/>
		</label>
		{#if tab === "reflection"}
			<label class="block">
				<span class="text-2xs opacity-70">Headers, one per line</span>
				<textarea
					class="input h-20 w-full py-1 font-mono text-sm"
					autocapitalize="off"
					autocorrect="off"
					spellcheck="false"
					placeholder="authorization: Bearer …"
					data-testid="proto-add-headers"
					bind:value={headers}
				></textarea>
			</label>
		{:else}
			<button
				type="button"
				class="proto-add-drop {dragging ? 'border-primary-500 bg-primary-500/10' : 'hover:bg-primary-500/5'}"
				aria-label={protoTab ? "Choose .proto files" : "Choose a descriptor set"}
				data-testid="proto-add-drop"
				on:click={() => fileInput.click()}
				on:dragover|preventDefault={() => (dragging = true)}
				on:dragleave={() => (dragging = false)}
				on:drop|preventDefault={drop}
			>
				<Upload size={18} class="opacity-60" />
				{#if files.length}
					<span class="break-all font-mono text-xs" data-testid="proto-add-files">{files.map(protoPath).join(", ")}</span>
				{:else}
					<span class="text-xs">{protoTab ? "Drop .proto files or choose" : "Drop a descriptor set or choose"}</span>
					<span class="text-2xs opacity-60">
						{protoTab ? "Compiled together, so imports resolve" : "protoc --descriptor_set_out --include_imports"}
					</span>
				{/if}
			</button>
			<!-- A descriptor set takes any file: iOS has no type for .pb or .desc,
			     so an accept list would grey them out in its file picker. -->
			<input
				type="file"
				class="hidden"
				tabindex="-1"
				multiple={protoTab}
				accept={protoTab ? ".proto" : undefined}
				data-testid="proto-add-input"
				bind:this={fileInput}
				on:change={picked}
			/>
			{#if protoTab}
				<button
					type="button"
					class="-mt-1 self-start text-xs text-primary-500"
					data-testid="proto-add-folder"
					on:click={() => folderInput.click()}>Choose a folder</button
				>
				<input
					type="file"
					class="hidden"
					tabindex="-1"
					webkitdirectory
					data-testid="proto-add-folder-input"
					bind:this={folderInput}
					on:change={picked}
				/>
			{/if}
		{/if}

		{#if readError}
			<p class="text-xs text-error-500" data-testid="proto-add-error">{readError}</p>
		{:else if refusal}
			<p class="whitespace-pre-wrap break-words text-xs text-error-500" data-testid="proto-add-error" data-code={refusal.code}>
				{refusal.message}
			</p>
		{/if}

		<div class="proto-add-actions">
			<button type="button" class="btn btn-sm {neutral}" on:click={() => dispatch("back")}>Cancel</button>
			<button type="submit" class="btn btn-sm {primary}" disabled={!ready} data-testid="proto-add-submit">
				{#if busy}{tab === "reflection" ? "Fetching…" : "Adding…"}{:else}{tab === "reflection" ? "Fetch" : "Add"}{/if}
			</button>
		</div>
	</form>
</div>

<style>
	.proto-add-tabs {
		display: flex;
		gap: 0.25rem;
	}
	.proto-add-drop {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.25rem;
		padding: 1.25rem 1rem;
		border: 2px dashed rgb(var(--color-surface-400) / 0.6);
		cursor: pointer;
		text-align: center;
	}
	.proto-add-actions {
		display: flex;
		justify-content: flex-end;
		gap: 0.5rem;
	}
	/* Phone width: the tabs wrap, the actions share the width, and the Back
	   link hides (Settings' own steps back). */
	@media (max-width: 40rem) {
		:global(html.mobile) .proto-back {
			display: none;
		}
		.proto-add-tabs {
			flex-wrap: wrap;
		}
		.proto-add-actions > :global(*) {
			flex: 1;
		}
	}
</style>

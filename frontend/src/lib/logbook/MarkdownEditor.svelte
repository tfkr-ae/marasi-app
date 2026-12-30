<script>
	// Reusable direct CodeMirror 6 Markdown editor for Logbook text fields
	// (finding Writeup, Treatment plan, test case Note, and retest notes).
	// Mounts EditorView directly with zero debounce so ⌘↵ / ⌘S Save never drops
	// recent keystrokes. Includes a compact Write | Preview toggle and a
	// one-click Insert artifact picker alongside live `artifact:` / `![`
	// autocomplete.
	import { createEventDispatcher, onDestroy, onMount, tick } from "svelte";
	import { EditorView } from "@codemirror/view";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { ChevronDown, FileIcon, FileText, ImageIcon, Paperclip, Video } from "lucide-svelte";
	import { lineWrap, marasiConfig } from "../../stores.js";
	import SegmentedControl from "../components/SegmentedControl.svelte";
	import { editorVim } from "../editorVimApp.js";
	import { mobile } from "../platform.js";
	import { formatSize, previewOf } from "./artifacts.js";
	import { artifactMarkdown } from "./markdown.js";
	import {
		buildMarkdownEditorState,
		createMarkdownCompartments,
		markdownCompartmentValues,
		savedArtifactsOf,
	} from "./markdownEditor.js";
	import MarkdownView from "./MarkdownView.svelte";

	/** Current Markdown text. */
	export let value = "";
	/** The current record's Artifacts array (staged uploads without persisted IDs are filtered out). */
	export let artifacts = [];
	/** Logbook store exposing readArtifact and downloadArtifact, for Preview mode. */
	export let store = null;
	/** Optional identity; changing it resets undo history and switches back to Write mode. */
	export let docId = "";
	export let placeholder = "";
	export let ariaLabel = "";
	/** DOM id placed on the editable content element for label association / selectors. */
	export let fieldId = "";
	/** Field name exposed as `data-field` on the root wrapper. */
	export let dataField = "";
	/** Grow height with content (used in inline fixes). */
	export let autoGrow = false;
	/** Fill the flex parent's height (used in the modal's expanded view). */
	export let fill = false;
	/** Explicit scrollable height (e.g. `"12rem"`) when neither `autoGrow` nor `fill` is set. */
	export let height = "";
	/** Focus the editor on mount. */
	export let autofocus = false;
	/** Dispatch `"save"` on ⌘↵ / Ctrl+↵ without inserting a blank line. */
	export let saveOnModEnter = false;
	/** Dispatch `"leave"` on Esc after closing popups / exiting Vim insert mode. */
	export let leaveOnEscape = false;
	export let readonly = false;

	const dispatch = createEventDispatcher();
	const ICONS = { image: ImageIcon, video: Video, pdf: FileText, text: FileText, file: FileIcon };
	const MODES = [
		{ value: "write", label: "Write", title: "Edit Markdown" },
		{ value: "preview", label: "Preview", title: "Preview rendered Markdown" },
	];

	let rootEl;
	let hostEl;
	let pickerWrapEl;
	let insertBtnEl;
	let pickerMenuEl;
	let view = null;
	let mode = "write";
	let pickerOpen = false;
	const tracked = { docId, text: value ?? "" };
	let applyingExternal = false;
	let appliedValues = null;

	$: savedArtifacts = savedArtifactsOf(artifacts);
	$: pendingArtifactCount = (artifacts ?? []).length - savedArtifacts.length;
	$: insertDisabled = readonly || savedArtifacts.length === 0;
	$: insertTitle = savedArtifacts.length
		? "Insert an artifact reference at the cursor"
		: pendingArtifactCount > 0
			? "Save uploaded artifacts first to insert references"
			: "No artifacts attached to this record";

	// Keep a fresh reference for the completion source closure.
	let currentArtifacts = [];
	$: currentArtifacts = savedArtifacts;

	const compartments = createMarkdownCompartments();

	$: values = markdownCompartmentValues({
		light: $modeCurrent,
		wrap: $lineWrap,
		vimExtension: $marasiConfig?.VimEnabled && !readonly ? editorVim() : [],
		readonly,
		placeholder,
		ariaLabel,
		fieldId,
	});

	function buildState(text) {
		return buildMarkdownEditorState({
			doc: text ?? "",
			compartments,
			values,
			getArtifacts: () => currentArtifacts,
			autoGrow,
			onChange: (next) => {
				if (applyingExternal) return;
				tracked.text = next;
				value = next;
				dispatch("change", next);
			},
			onSave: saveOnModEnter ? () => dispatch("save") : null,
			onLeave: leaveOnEscape ? () => dispatch("leave") : null,
		});
	}

	/** Focuses the CodeMirror editor (switching back to Write mode if needed). */
	export function focus() {
		if (mode !== "write") {
			mode = "write";
			tick().then(() => view?.focus());
		} else {
			view?.focus();
		}
	}

	/** Inserts `artifact`'s Markdown reference at the current cursor position. */
	export function insertArtifact(artifact) {
		const snippet = artifactMarkdown(artifact);
		if (!snippet) return;
		pickerOpen = false;
		const applyInsert = () => {
			if (!view) return;
			const { from, to } = view.state.selection.main;
			view.dispatch({
				changes: { from, to, insert: snippet },
				selection: { anchor: from + snippet.length },
			});
			view.focus();
		};
		if (mode !== "write") {
			mode = "write";
			tick().then(applyInsert);
		} else {
			applyInsert();
		}
	}

	function openPicker() {
		if (insertDisabled) return;
		pickerOpen = true;
		tick().then(() => {
			const first = pickerMenuEl?.querySelector?.('[role="menuitem"]');
			if (first instanceof HTMLElement) first.focus();
		});
	}

	function closePicker({ restoreFocus = false } = {}) {
		pickerOpen = false;
		if (restoreFocus) tick().then(() => insertBtnEl?.focus());
	}

	function onInsertButtonKeydown(event) {
		if (event.key === "ArrowDown" && !pickerOpen && !insertDisabled) {
			event.preventDefault();
			openPicker();
		}
	}

	function onPickerKeydown(event) {
		if (!pickerOpen) return;
		const items = [...(pickerMenuEl?.querySelectorAll?.('[role="menuitem"]') ?? [])];
		if (!items.length) return;
		const idx = items.indexOf(document.activeElement);
		if (event.key === "ArrowDown") {
			event.preventDefault();
			items[(idx + 1) % items.length]?.focus();
		} else if (event.key === "ArrowUp") {
			event.preventDefault();
			items[(idx - 1 + items.length) % items.length]?.focus();
		} else if (event.key === "Home") {
			event.preventDefault();
			items[0]?.focus();
		} else if (event.key === "End") {
			event.preventDefault();
			items[items.length - 1]?.focus();
		} else if (event.key === "Escape") {
			event.preventDefault();
			event.stopPropagation();
			closePicker({ restoreFocus: true });
		} else if (event.key === "Tab") {
			closePicker();
		}
	}

	function setMode(nextMode) {
		mode = nextMode;
		pickerOpen = false;
		if (nextMode === "write") tick().then(() => view?.focus());
	}

	function syncFromProps(nextDocId, nextValue) {
		if (!view) return;
		const safeNext = nextValue ?? "";
		if (nextDocId !== tracked.docId) {
			tracked.docId = nextDocId;
			tracked.text = safeNext;
			mode = "write";
			pickerOpen = false;
			appliedValues = values;
			view.setState(buildState(safeNext));
			return;
		}
		if (safeNext !== tracked.text) {
			const current = view.state.doc.toString();
			tracked.text = safeNext;
			if (current === safeNext) return;
			applyingExternal = true;
			try {
				view.dispatch({
					changes: { from: 0, to: current.length, insert: safeNext },
				});
			} finally {
				applyingExternal = false;
			}
		}
	}

	function onWindowPointerDown(event) {
		if (!pickerOpen) return;
		if (pickerWrapEl?.contains(event.target)) return;
		closePicker();
	}

	function onRootKeydown(event) {
		if (event.key === "Escape" && pickerOpen) {
			event.preventDefault();
			event.stopPropagation();
			closePicker({ restoreFocus: true });
			return;
		}
		if (event.defaultPrevented) return;
		if (saveOnModEnter && event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
			event.preventDefault();
			event.stopPropagation();
			dispatch("save");
		} else if (leaveOnEscape && event.key === "Escape") {
			// CodeMirror's own keydown handles Escape while Write mode is focused;
			// this covers Escape pressed from Preview mode or the editor bar.
			if (mode === "write" && hostEl?.contains(event.target)) return;
			event.preventDefault();
			event.stopPropagation();
			dispatch("leave");
		}
	}

	onMount(() => {
		tracked.docId = docId;
		tracked.text = value ?? "";
		appliedValues = values;
		view = new EditorView({
			parent: hostEl,
			state: buildState(value ?? ""),
		});
		if (autofocus && !$mobile) tick().then(() => view?.focus());
	});

	onDestroy(() => {
		view?.destroy();
		view = null;
	});

	$: if (view) syncFromProps(docId, value);

	$: if (view && values !== appliedValues) {
		appliedValues = values;
		view.dispatch({
			effects: [
				compartments.theme.reconfigure(values.theme),
				compartments.wrap.reconfigure(values.wrap),
				compartments.vim.reconfigure(values.vim),
				compartments.ro.reconfigure(values.ro),
				compartments.placeholder.reconfigure(values.placeholder),
				compartments.attrs.reconfigure(values.attrs),
			],
		});
	}

	$: bodyStyle = !autoGrow && !fill && height ? `height: ${height}` : "";
</script>

<svelte:window on:pointerdown={onWindowPointerDown} />

<!-- svelte-ignore a11y-no-static-element-interactions -->
<div
	bind:this={rootEl}
	class="logbook-markdown-editor flex flex-col border border-surface-500/30 bg-white dark:bg-[#282c34] {fill ? 'min-h-0 flex-1' : ''}"
	data-markdown-editor
	data-markdown-mode={mode}
	data-field={dataField || undefined}
	on:keydown={onRootKeydown}
>
	<div class="flex h-7 flex-none items-center gap-2 border-b border-surface-500/30 bg-surface-100/80 px-1.5 dark:bg-surface-800/80">
		<div data-markdown-toggle>
			<SegmentedControl options={MODES} value={mode} label="Editor view" onPick={setMode} size="bar" />
		</div>
		<span class="flex-1"></span>
		<div bind:this={pickerWrapEl} class="relative flex-none">
			<button
				bind:this={insertBtnEl}
				type="button"
				class="inline-flex h-[1.375rem] items-center gap-1 px-1.5 text-2xs font-medium {insertDisabled
					? 'cursor-not-allowed text-dim-40'
					: 'text-dim-80 hover:bg-surface-500/15 hover:text-surface-900 dark:hover:text-surface-50'}"
				disabled={insertDisabled}
				title={insertTitle}
				aria-haspopup="menu"
				aria-expanded={pickerOpen}
				data-insert-artifact
				on:click={() => (pickerOpen ? closePicker() : openPicker())}
				on:keydown={onInsertButtonKeydown}
			>
				<Paperclip size={11} class="flex-none" aria-hidden="true" />
				<span>Insert artifact</span>
				{#if savedArtifacts.length}
					<span class="text-3xs tabular-nums text-dim-60">({savedArtifacts.length})</span>
				{/if}
				<ChevronDown size={11} class="flex-none" aria-hidden="true" />
			</button>
			{#if pickerOpen}
				<!-- svelte-ignore a11y-interactive-supports-focus -->
				<div
					bind:this={pickerMenuEl}
					class="absolute right-0 top-full z-30 mt-1 max-h-56 min-w-[15rem] max-w-[min(24rem,calc(100vw-2rem))] overflow-auto overscroll-contain border border-surface-500/30 bg-surface-50 py-1 shadow-xl dark:bg-surface-800"
					role="menu"
					aria-label="Insert artifact"
					data-artifact-picker
					on:keydown={onPickerKeydown}
				>
					<button
						type="button"
						class="sr-only"
						tabindex="-1"
						data-artifact-picker-close
						on:click={() => closePicker({ restoreFocus: true })}>Close</button
					>
					{#each savedArtifacts as artifact (artifact.ID)}
						<button
							type="button"
							role="menuitem"
							class="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-2xs hover:bg-primary-500/15"
							data-artifact-pick={artifact.ID}
							on:mousedown|preventDefault
							on:click={() => insertArtifact(artifact)}
						>
							<svelte:component this={ICONS[previewOf(artifact)]} size={13} class="flex-none text-primary-500" aria-hidden="true" />
							<span class="min-w-0 flex-1 truncate font-medium" title={artifact.Filename}>{artifact.Filename}</span>
							<span class="flex-none font-mono text-3xs tabular-nums text-dim-60">
								{artifact.MimeType || "file"}{#if artifact.Size != null} · {formatSize(artifact.Size)}{/if}
							</span>
						</button>
					{/each}
				</div>
			{/if}
		</div>
	</div>

	<div
		bind:this={hostEl}
		class="logbook-markdown-host w-full {fill ? 'min-h-0 flex-1' : ''} {mode !== 'write' ? 'hidden' : ''}"
		style={bodyStyle}
	></div>

	{#if mode === "preview"}
		<div
			class="logbook-markdown-preview w-full overflow-auto overscroll-contain px-3 py-2 {autoGrow ? 'min-h-[5.5rem]' : ''} {fill ? 'min-h-0 flex-1' : ''}"
			style={bodyStyle}
			data-markdown-preview
		>
			{#if (value ?? "").trim()}
				<MarkdownView text={value} artifacts={savedArtifacts} {store} />
			{:else}
				<p class="text-xs text-dim-50">Nothing to preview yet.</p>
			{/if}
		</div>
	{/if}
</div>

<style>
	.logbook-markdown-editor:has(.cm-focused) {
		box-shadow: inset 0 -2px 0 rgb(var(--color-primary-500));
	}
	.logbook-markdown-host :global(.cm-editor) {
		height: 100%;
	}
	.logbook-markdown-host :global(.cm-focused) {
		outline: none;
	}
</style>

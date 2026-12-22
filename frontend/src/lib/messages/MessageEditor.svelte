<script context="module">
	import { EditorView } from "@codemirror/view";
	import { COMPACT_EDITOR_THEME } from "../editorLua.js";

	const errorTheme = EditorView.baseTheme({
		".cm-message-error-line": { backgroundColor: "rgb(var(--color-error-500) / 0.12)" },
		".cm-message-error": {
			textDecoration: "underline wavy rgb(var(--color-error-500))",
			textUnderlineOffset: "3px",
		},
	});
</script>

<script>
	// An editor for one message's text: a held stream message (protobuf text
	// form, JSON, or UTF-8 text), a trailer block's "name: value" lines, or
	// read-only hex. It marks the line and column of a text error Marasi
	// named. Used by the Checkpoint page and the Messages modal's Inject tab,
	// and meant for its Checkpoint tab too; it knows nothing of any of them.
	import EditableText from "../prettify/EditableText.svelte";
	import { Decoration } from "@codemirror/view";
	import { editorTheme } from "../editorTheme.js";
	import { editorVim } from "../editorVimApp.js";
	import { findMemory } from "../editorFindMemory.js";
	import { modeCurrent } from "@skeletonlabs/skeleton";
	import { createEventDispatcher } from "svelte";
	import { marasiConfig } from "../../stores";
	import { appKeys } from "../editorKeys.js";
	import { longStrings } from "../longStrings.js";
	import { languageExtensions } from "./protobufText.js";
	import { markerOffset } from "./messageEditor.js";

	/** Whose text it is (EditableText). */
	export let id;
	/** The text shown. */
	export let value = "";
	/** "protobuf", "json" or null. */
	export let language = null;
	/** The body format to prettify the text as; null for none. */
	export let format = null;
	export let readonly = false;
	/** The Wrap lines toggle. */
	export let wrap = false;
	/** Its Prettify, to bind (EditableText). */
	export let status = undefined;
	/**
	 * { line, column }, 1-based with the column in UTF-8 bytes as Marasi
	 * counts it, to mark; null or line 0 for none.
	 */
	export let errorAt = null;
	/** Set while long lines aren't wrapped (see longStrings.js). */
	export let wrapSuspended = false;
	/** The key its find panel remembers its query under (editorFindMemory.js). */
	export let findKey = undefined;

	const dispatch = createEventDispatcher();
	let editor;

	/** Focuses the editor. */
	export const focus = () => editor?.focus();
	/** What the Prettify button does. */
	export const togglePrettify = () => editor?.togglePrettify();
	/** Ends a scan, so the text stays as it shows. */
	export const cancelPrettify = () => editor?.cancelPrettify();

	// The error's line, and the character at its column (or the line's end).
	function errorMark(at) {
		if (!at?.line) return [];
		return [
			errorTheme,
			EditorView.decorations.compute(["doc"], (state) => {
				if (at.line > state.doc.lines) return Decoration.none;
				const line = state.doc.line(at.line);
				const from = line.from + markerOffset(line.text, 1, at.column || 1);
				const ranges = [Decoration.line({ class: "cm-message-error-line" }).range(line.from)];
				if (from < line.to) ranges.push(Decoration.mark({ class: "cm-message-error" }).range(from, from + 1));
				return Decoration.set(ranges, true);
			}),
		];
	}

	$: theme = editorTheme($modeCurrent);
	$: extensions = [
		COMPACT_EDITOR_THEME,
		appKeys,
		...($marasiConfig.VimEnabled && !readonly ? editorVim() : []),
		...languageExtensions(language),
		longStrings({ wrap, mode: $marasiConfig.WrapMode, onSuspend: (on) => (wrapSuspended = on) }),
		...errorMark(errorAt),
		...findMemory(findKey),
	];
</script>

<EditableText
	bind:this={editor}
	bind:status
	{id}
	{value}
	{format}
	{readonly}
	on:change={(event) => dispatch("change", event.detail)}
	class="text-xs {readonly ? 'opacity-80' : ''}"
	{theme}
	{extensions}
/>

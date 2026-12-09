<script>
	// One pattern of a scope rule as a one-line CodeMirror box: regex tokens
	// coloured, and the service's error underlined at the fragment it names
	// (errorRange turns its byte offset into characters), as the Ledger's
	// query box underlines Marasi's query error. Enter calls onEnter; a pasted
	// newline is dropped.
	import { onDestroy, onMount } from "svelte";
	import { EditorState, StateEffect, StateField } from "@codemirror/state";
	import { Decoration, EditorView, MatchDecorator, ViewPlugin, keymap, placeholder } from "@codemirror/view";
	import { errorRange } from "./scopeRules.js";

	export let value = "";
	/** The service's error for `value`, `{message, position}`, or null. */
	export let error = null;
	/** The editable element's accessible name. */
	export let label = "";
	export let hint = "any";
	export let readonly = false;
	export let onEnter = () => {};
	/** Classes for the box, to match the modal's fields. */
	export let boxClass = "";

	let parent;
	let view;

	const tokens = new MatchDecorator({
		regexp: /(\\.)|([()|])|([[\]])|([*+?]|\{\d+(,\d*)?\})|(\.)/g,
		decoration: (m) =>
			Decoration.mark({ class: m[1] ? "rx-escape" : m[2] ? "rx-group" : m[3] ? "rx-class" : m[4] ? "rx-quant" : "rx-dot" }),
	});
	const highlight = ViewPlugin.fromClass(
		class {
			constructor(v) {
				this.decorations = tokens.createDeco(v);
			}
			update(u) {
				this.decorations = tokens.updateDeco(u, this.decorations);
			}
		},
		{ decorations: (p) => p.decorations },
	);

	const setError = StateEffect.define();
	const errorField = StateField.define({
		create: () => Decoration.none,
		update(deco, tr) {
			deco = deco.map(tr.changes);
			for (const e of tr.effects) if (e.is(setError)) deco = e.value;
			return deco;
		},
		provide: (f) => EditorView.decorations.from(f),
	});

	onMount(() => {
		view = new EditorView({
			parent,
			state: EditorState.create({
				doc: value,
				extensions: [
					highlight,
					errorField,
					placeholder(hint),
					EditorState.readOnly.of(readonly),
					EditorView.editable.of(!readonly),
					EditorState.transactionFilter.of((tr) => (tr.newDoc.lines > 1 ? [] : tr)),
					keymap.of([{ key: "Enter", run: () => (onEnter(), true) }]),
					EditorView.contentAttributes.of({ spellcheck: "false", autocorrect: "off", autocapitalize: "off", "aria-label": label, "data-pattern": label.toLowerCase() }),
					EditorView.updateListener.of((u) => {
						if (u.docChanged) value = u.state.doc.toString();
					}),
				],
			}),
		});
	});
	onDestroy(() => view?.destroy());

	$: if (view && value !== view.state.doc.toString()) {
		view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value } });
	}
	$: if (view) {
		const range = error ? errorRange(view.state.doc.toString(), error) : null;
		const deco = range
			? Decoration.set([Decoration.mark({ class: "rx-error", attributes: { title: error.message } }).range(range.from, range.to)])
			: Decoration.none;
		view.dispatch({ effects: setError.of(deco) });
	}
	$: message = (error?.message ?? "").replace(/^error parsing regexp: /, "");
</script>

<div class="pf flex min-w-0 flex-col">
	<div class="flex items-center px-2 {boxClass} {error ? 'ring-1 ring-inset ring-error-500' : ''} {readonly ? 'opacity-70' : ''}">
		<div bind:this={parent} class="pf-editor min-w-0 flex-1"></div>
	</div>
	{#if error}
		<span class="mt-0.5 truncate font-mono text-3xs text-error-500" title={message} data-testid="pattern-error">{message}</span>
	{/if}
</div>

<style>
	.pf-editor :global(.cm-editor) {
		background: transparent;
		font-size: 0.75rem;
	}
	.pf-editor :global(.cm-editor.cm-focused) {
		outline: none;
	}
	.pf-editor :global(.cm-scroller) {
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
		overflow: hidden;
		line-height: 1.5;
	}
	.pf-editor :global(.cm-content),
	.pf-editor :global(.cm-line) {
		padding: 0;
		caret-color: currentColor;
	}
	/* Skeleton outlines anything focused in a modal, and an editable element
	   is always :focus-visible. */
	.pf-editor :global(.cm-content:focus-visible) {
		outline: none !important;
	}
	.pf-editor :global(.cm-placeholder) {
		color: inherit;
		opacity: 0.4;
		font-style: italic;
	}
	.pf-editor :global(.rx-escape) {
		color: rgb(var(--color-tertiary-700));
	}
	.pf-editor :global(.rx-group) {
		color: rgb(var(--color-primary-600));
		font-weight: 700;
	}
	.pf-editor :global(.rx-class) {
		color: rgb(var(--color-success-700));
	}
	.pf-editor :global(.rx-quant),
	.pf-editor :global(.rx-dot) {
		color: rgb(var(--color-warning-700));
		font-weight: 700;
	}
	:global(.dark) .pf-editor :global(.rx-escape) {
		color: rgb(var(--color-tertiary-400));
	}
	:global(.dark) .pf-editor :global(.rx-group) {
		color: rgb(var(--color-primary-400));
	}
	:global(.dark) .pf-editor :global(.rx-class) {
		color: rgb(var(--color-success-400));
	}
	:global(.dark) .pf-editor :global(.rx-quant),
	:global(.dark) .pf-editor :global(.rx-dot) {
		color: rgb(var(--color-warning-400));
	}
	.pf-editor :global(.rx-error) {
		text-decoration: underline wavy rgb(var(--color-error-500));
		text-underline-offset: 3px;
	}
</style>

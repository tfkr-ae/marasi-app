<script>
	// The Marasi menu for a code editor: a right-click in any CodeMirror
	// editor (not the Ledger query editor) opens it in place of the system's
	// menu. It offers the selection's Copy and Send to CyberChef, the
	// clicked header's Hide (editorMenu.js), and, in an editor that shows a
	// pair, that pair's own actions from the page around it
	// (pairEditorMenu.js), all drawn by the Ledger's RowMenu.
	// The root layout mounts it on desktop; a phone or tablet has
	// SelectionChefButton instead. An editor inside a modal or drawer gets
	// the menu inside that overlay, since the overlay makes the rest of the
	// app inert. The menu sits in a non-modal dialog while it shows, so the
	// overlay isolation (overlayIsolation.js) takes it as the top overlay:
	// Escape cancels the dialog, which closes the menu, not the modal.
	import { onMount } from "svelte";
	import { findEditorView, getEditorView, loadEditorView } from "../lazyEditorView.js";
	import { getToastStore } from "@skeletonlabs/skeleton";
	import RowMenu from "../ledger/RowMenu.svelte";
	import {
		editorMenuFor,
		headerAtContext,
		isContextPress,
		resolveContextSelection,
		selectionAt,
		selectionHeader,
	} from "./editorMenu.js";
	import { pairMenuAt, withPairItems } from "../pairEditorMenu.js";
	import { recipes } from "./documents.js";
	import { sendTextToChef } from "./cyberchef/sendAction.js";
	import { chefShown } from "../platform.js";
	import { hiddenHeadersStore } from "../../stores/hiddenHeadersStore.js";
	import { toastError, toastDone, toastUndo } from "../toasts.js";

	const toastStore = getToastStore();
	const OVERLAY = "dialog[open], .modal-backdrop, .drawer-backdrop";

	let menu = { open: false, x: 0, y: 0 };
	// The selection the menu acts on: { editor, view, text } or null.
	let selection = null;
	// The HTTP header under the pointer: { editor, view, header } or null.
	let clickedHeader = null;
	// The pair the editor shows: { items, run, title, detail } or null.
	let pair = null;
	// The editor right-clicked: { editor, view }.
	let clicked = null;
	let host = null;

	$: items = menu.open
		? withPairItems(
				editorMenuFor({
					recipes: $recipes,
					chef: $chefShown,
					header: clickedHeader?.header ?? null,
					hasSelection: Boolean(selection?.text),
				}),
				pair?.items,
			)
		: [];
	$: header = selection ? selectionHeader(selection.text) : null;

	// Load @codemirror/view lazily on first editor interaction so the root
	// layout does not pull the entire CodeMirror chunk into Home startup.
	const findView = findEditorView;
	const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || "");

	// Preload on focusin inside any CodeMirror editor so right-click is synchronous.
	function onFocusIn(event) {
		const targetEl = event.target?.nodeType === 3 ? event.target.parentElement : event.target;
		if (targetEl?.closest?.(".cm-editor")) loadEditorView().catch(() => {});
	}

	// Selection captured on a context-menu mousedown before the browser or
	// CodeMirror can collapse or shrink it prior to `contextmenu`.
	let pendingSelection = null;

	function onMouseDown(event) {
		pendingSelection = null;
		const mac = isMac();
		if (!isContextPress(event, { mac })) return;
		const targetEl = event.target?.nodeType === 3 ? event.target.parentElement : event.target;
		if (!targetEl?.closest?.(".cm-editor")) return;
		if (!getEditorView()) {
			loadEditorView().catch(() => {});
			return;
		}
		const found = selectionAt(event.target, findView, document.getSelection());
		if (!found) return;
		pendingSelection = { editor: found.editor, selection: found, at: Date.now() };
		// Stop the browser's right-click selection adjustment from collapsing
		// the highlight before `contextmenu` fires. On macOS, Ctrl+Click also
		// triggers CodeMirror's left-button mouse selection, so stop it there.
		event.preventDefault();
		if (mac && event.button === 0 && event.ctrlKey) event.stopPropagation();
	}

	function clearPending() {
		pendingSelection = null;
	}

	function openMenuFromContext(event, editor, pending) {
		const live = selectionAt(event.target, findView, document.getSelection());
		const found = resolveContextSelection(live, pending, { editor });
		const hdr = headerAtContext(event.target, findView, { x: event.clientX, y: event.clientY });
		const pairMenu = editor && !editor.closest(".ledger-query") ? pairMenuAt(editor) : null;
		if (!found && !hdr && !pairMenu) return false;
		selection = found;
		clickedHeader = hdr;
		pair = pairMenu;
		clicked = found ?? hdr ?? { editor, view: findView(editor) };
		host = clicked.editor.closest(OVERLAY);
		menu = { open: true, x: event.clientX, y: event.clientY };
		return true;
	}

	function onContextMenu(event) {
		const pending = pendingSelection;
		pendingSelection = null;
		if (event.defaultPrevented) return;
		const targetEl = event.target?.nodeType === 3 ? event.target.parentElement : event.target;
		const editor = targetEl?.closest?.(".cm-editor");
		if (!editor) return;
		if (!getEditorView()) {
			const hasDomSelection = Boolean(document.getSelection()?.toString());
			const isPairEditor = !editor.closest(".ledger-query") && Boolean(pairMenuAt(editor));
			if (!hasDomSelection && !isPairEditor) {
				loadEditorView().catch(() => {});
				return;
			}
			event.preventDefault();
			loadEditorView()
				.then(() => openMenuFromContext(event, editor, pending))
				.catch(() => {});
			return;
		}
		if (openMenuFromContext(event, editor, pending)) event.preventDefault();
	}

	// Moves the menu into `target` (an overlay), or leaves it where it is.
	function portal(node, target) {
		const home = node.parentNode;
		const place = (to) => (to ?? home)?.appendChild(node);
		place(target);
		return {
			update: place,
			destroy: () => node.remove(),
		};
	}

	async function copy(text) {
		try {
			await navigator.clipboard.writeText(text);
			toastDone(toastStore, "Copied");
		} catch {
			toastError(toastStore, "Failed to copy");
		}
	}

	async function hideClickedHeader(name, displayName) {
		try {
			const res = await hiddenHeadersStore.hideHeader(name);
			const where = res.scope === "project" ? " for this project" : "";
			toastUndo(toastStore, `Hid ${displayName || res.rule}${where}`, () => {
				res.undo().catch((error) => toastError(toastStore, "Failed to undo", error));
			});
		} catch (error) {
			toastError(toastStore, "Failed to hide header", error);
		}
	}

	function run(action) {
		if (action.type === "pair") {
			pair?.run(action.action);
			return;
		}
		if (action.type === "hide-header") {
			hideClickedHeader(action.name, action.displayName);
			return;
		}
		const text = selection?.text;
		if (!text) return;
		if (action.type === "copy") copy(text);
		else if (action.type === "send-to-chef") sendTextToChef(text, toastStore, action.target);
	}

	// Shows the dialog by setting `open`, which the isolation watches for, and
	// closes it on the way out, so the isolation hands focus back.
	function asDialog(node) {
		node.show();
		const cancel = (event) => {
			event.preventDefault();
			menu = { ...menu, open: false };
		};
		node.addEventListener("cancel", cancel);
		return {
			destroy() {
				node.removeEventListener("cancel", cancel);
				if (node.open) node.close();
			},
		};
	}

	function onClose(event) {
		const view = clicked?.view;
		if (event.detail.refocus && view?.dom.isConnected) view.focus();
	}

	onMount(() => {
		window.addEventListener("focusin", onFocusIn, true);
		window.addEventListener("mousedown", onMouseDown, true);
		window.addEventListener("keydown", clearPending, true);
		window.addEventListener("contextmenu", onContextMenu);
		return () => {
			window.removeEventListener("focusin", onFocusIn, true);
			window.removeEventListener("mousedown", onMouseDown, true);
			window.removeEventListener("keydown", clearPending, true);
			window.removeEventListener("contextmenu", onContextMenu);
		};
	});
</script>

<div class="editor-selection-menu" use:portal={host}>
	{#if menu.open}
		<dialog use:asDialog class="editor-selection-dialog" aria-label="Editor actions">
			<RowMenu
				bind:open={menu.open}
				x={menu.x}
				y={menu.y}
				{items}
				label={selection ? "Actions for the selection" : pair ? `Actions for ${pair.title}` : "Actions for the header"}
				extendHint={false}
				on:action={(event) => run(event.detail)}
				on:close={onClose}
			>
				<div slot="header" data-testid="editor-menu-header">
					{#if header}
						<div class="font-semibold">Selection <span class="font-normal opacity-60">· {header.size}</span></div>
						{#if header.preview}
							<div class="mt-0.5 truncate font-mono text-2xs opacity-70" title={header.preview}>{header.preview}</div>
						{/if}
					{:else if clickedHeader?.header}
						<div class="font-semibold">Header</div>
						<div class="mt-0.5 truncate font-mono text-2xs opacity-70" title={clickedHeader.header.name}>
							{clickedHeader.header.name}
						</div>
					{:else if pair}
						<div class="font-semibold">{pair.title}</div>
						{#if pair.detail}
							<div class="mt-0.5 truncate font-mono text-2xs opacity-70" title={pair.detail}>{pair.detail}</div>
						{/if}
					{/if}
				</div>
			</RowMenu>
		</dialog>
	{/if}
</div>

<style>
	/* The dialog only holds the menu, which places itself (fixed). */
	.editor-selection-dialog {
		position: fixed;
		inset: 0 auto auto 0;
		width: 0;
		height: 0;
		margin: 0;
		padding: 0;
		border: 0;
		overflow: visible;
		background: transparent;
		/* A dialog's own default is CanvasText, dark even in dark mode. */
		color: inherit;
		z-index: 1000;
	}
</style>

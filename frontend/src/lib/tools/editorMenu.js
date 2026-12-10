// The editor selection menu: the Marasi menu a right-click on a code
// editor's selected text opens (EditorSelectionMenu.svelte), in the item
// shape of the Ledger's row menu (ledger/rowMenu.js), which RowMenu.svelte
// draws. Plain functions, so they load under node.
//
// Actions:
//   { type: "copy" }                    the selected text to the clipboard
//   { type: "send-to-chef", target }    the selected text into recipe
//                                       `target` (an id, or "new")
//   { type: "hide-header", name, displayName }
//                                       adds an HTTP header to the hidden list
import { hiddenHeadersField } from "../hiddenHeaders.js";
import { headerAtLine } from "../hiddenHeadersRules.js";
import { documentTargetItem } from "./documentTargets.js";

/**
 * The menu for an editor right-click. `recipes` is the recipe collection's
 * { items, openId }; `chef` is whether the app offers CyberChef; `header` is
 * the HTTP header `{ name, lowerName }` under the pointer when right-clicking
 * in an HTTP pair editor; `hasSelection` is false on a header-only right-click.
 */
export function editorMenuFor({ recipes = null, chef = true, header = null, hasSelection = true } = {}) {
  const items = [];
  if (hasSelection) {
    items.push({ id: "copy", label: "Copy", icon: "copy", action: { type: "copy" } });
    if (chef) {
      items.push(
        documentTargetItem({
          id: "chef",
          label: "Send to CyberChef",
          icon: "cooking-pot",
          noun: "recipe",
          documents: recipes,
          actionId: "global.send-to-cyberchef",
          action: { type: "send-to-chef" },
          defaultTarget: "new",
        }),
      );
    }
  }
  if (header) {
    if (items.length > 0) items.push("sep");
    items.push({
      id: "hide-header",
      label: `Hide ${header.name}`,
      icon: "eye-off",
      action: { type: "hide-header", name: header.lowerName, displayName: header.name },
    });
  }
  return items;
}

/** What the menu's header says about `text`: its size and first line. */
export function selectionHeader(text) {
  const value = String(text ?? "");
  const lines = value.split("\n").length;
  const chars = value.length;
  const size = `${chars.toLocaleString()} ${chars === 1 ? "character" : "characters"}`;
  return {
    size: lines > 1 ? `${size} · ${lines.toLocaleString()} lines` : size,
    preview: value.trim().split("\n")[0].slice(0, 120),
  };
}

const elementOf = (target) => (target?.nodeType === 3 ? target.parentElement : target);

/**
 * True for a mousedown that opens a context menu: secondary button on any
 * platform, or Ctrl+primary button on macOS.
 */
export function isContextPress(event, { mac = false } = {}) {
  if (!event) return false;
  return event.button === 2 || Boolean(mac && event.button === 0 && event.ctrlKey);
}

/**
 * The selection to act on when `contextmenu` fires in `editor`: prefers a
 * fresh selection snapshotted on the preceding context-menu mousedown in that
 * same editor, so a right-click or Ctrl+click that collapses or shrinks the
 * selection before `contextmenu` never loses it.
 */
export function resolveContextSelection(liveSelection, pendingSelection, { editor, now = Date.now(), maxAgeMs = 2000 } = {}) {
  if (
    pendingSelection?.selection &&
    editor &&
    pendingSelection.editor === editor &&
    now - pendingSelection.at <= maxAgeMs
  ) {
    return pendingSelection.selection;
  }
  return liveSelection ?? null;
}

/**
 * The text a right-click on `target` acts on: the selection of the editor
 * (`.cm-editor`) it is in, or null when it is outside one, in the Ledger
 * query editor (a Marasi query isn't data to decode), or nothing is
 * selected. `findView(el)` gives an editor element's EditorView; an editor
 * that isn't editable leaves its selection to the page (`domSelection`).
 * Returns { editor, view, text }.
 */
export function selectionAt(target, findView, domSelection = null) {
  const editor = elementOf(target)?.closest?.(".cm-editor");
  if (!editor || editor.closest(".ledger-query")) return null;
  const view = findView(editor);
  const main = view?.state.selection.main;
  let text = main && !main.empty ? view.state.sliceDoc(main.from, main.to) : "";
  if (!text && domSelection && !domSelection.isCollapsed && editor.contains(domSelection.anchorNode)) {
    text = domSelection.toString();
  }
  return text ? { editor, view, text } : null;
}

/**
 * The HTTP header under `coords` (`{ x, y }`) in a CodeMirror HTTP editor that
 * mounts `hiddenHeaders`, or null when outside one, on the start line, or in
 * the body. Returns `{ editor, view, header }`.
 */
export function headerAtContext(target, findView, coords) {
  const editor = elementOf(target)?.closest?.(".cm-editor");
  if (!editor || editor.closest(".ledger-query")) return null;
  const view = findView(editor);
  if (!view?.state?.field?.(hiddenHeadersField, false)) return null;
  const pos = view.posAtCoords?.(coords);
  if (pos == null) return null;
  const line = view.state.doc.lineAt(pos);
  const header = headerAtLine(view.state.doc, line.number);
  return header ? { editor, view, header } : null;
}

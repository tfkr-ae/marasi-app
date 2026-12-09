// Whether text is selected in an editor, so a phone's sideways swipes
// (paneSwipe.js, the Ledger drawer's stage) leave the touch to the
// selection: dragging its handles or a long press that extends it moves
// sideways too, and a pager taking that move leaves no way to change the
// selection.
//
// It asks CodeMirror, not the page's DOM selection: after a tap clears a
// selection, iOS can keep a stale native range (its handles and edit menu
// stay up) while the editor's own selection is already a caret, and the
// swipe must come back then.

import { EditorView } from "@codemirror/view";

/** The editors' root element (CodeMirror). */
export const EDITOR_SELECTOR = ".cm-editor";

/**
 * Whether an editor (anything with `hasFocus` and `state.selection.ranges`)
 * holds selected text the user is working with: focused, with at least one
 * non-empty range. A blurred editor keeps its selection in its state, but
 * the user has left it, so it doesn't count.
 */
export function holdsSelection(view) {
  if (!view?.hasFocus) return false;
  return (view.state?.selection?.ranges ?? []).some((range) => !range.empty);
}

/** Whether an editor inside `within` (default: the page) holds a selection. */
export function editorSelectionHeld(within = null) {
  if (typeof document === "undefined") return false;
  const root = within ?? document;
  for (const el of root.querySelectorAll(EDITOR_SELECTOR)) {
    if (holdsSelection(EditorView.findFromDOM(el))) return true;
  }
  return false;
}

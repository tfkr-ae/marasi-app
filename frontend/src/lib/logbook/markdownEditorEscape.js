// Modal Escape helper for MarkdownEditor: lets an open Insert artifact picker,
// CodeMirror autocomplete popup, search panel, or Vim insert/visual/ex mode
// consume Escape before RecordModal collapses or closes.
import { closeCompletion, completionStatus } from "@codemirror/autocomplete";
import { closeSearchPanel, searchPanelOpen } from "@codemirror/search";
import { EditorView } from "@codemirror/view";
import { Vim, getCM } from "@replit/codemirror-vim";

/**
 * Returns true if an active MarkdownEditor (or an inline ArtifactInspect
 * lightbox opened from its Preview) inside `root` consumed Escape (closing the
 * artifact inspect overlay, picker, autocomplete popup, search panel, or
 * exiting Vim insert/visual/ex mode).
 */
export function consumeMarkdownEditorEscape(root) {
  if (!root) return false;
  const inspectClose = root.querySelector?.("[data-artifact-inspect-overlay] [data-artifact-inspect-close]");
  if (inspectClose) {
    inspectClose.click();
    return true;
  }
  const openPicker = root.querySelector?.("[data-artifact-picker-close]");
  if (openPicker) {
    openPicker.click();
    return true;
  }
  const active = typeof document !== "undefined" ? document.activeElement : null;
  if (!active || !root.contains(active)) return false;
  const view = EditorView.findFromDOM(active);
  if (!view) return false;
  if (completionStatus(view.state) !== null) {
    closeCompletion(view);
    return true;
  }
  if (searchPanelOpen(view.state)) {
    closeSearchPanel(view);
    return true;
  }
  const cm = getCM(view);
  const vim = cm?.state?.vim;
  if (vim && (vim.insertMode || vim.visualMode || vim.exMode)) {
    Vim.handleKey(cm, "<Esc>", "user");
    return true;
  }
  return false;
}

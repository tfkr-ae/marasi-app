// Find from a button outside an editor: the Ledger drawer's pane headers
// carry a search icon beside Copy instead of the magnifier in the editor's
// corner (editorFindButton.js). The icon opens CodeMirror's find panel in
// the editor inside `container`, or closes it when it is open.
import { closeSearchPanel, openSearchPanel, searchPanelOpen } from "@codemirror/search";
import { EditorView } from "@codemirror/view";

/** The CodeMirror view inside `container`, or null. */
export function editorIn(container) {
  const dom = container?.querySelector?.(".cm-editor");
  return dom ? EditorView.findFromDOM(dom) : null;
}

/** Whether the editor inside `container` has its find panel open. */
export const findOpenIn = (container) => {
  const view = editorIn(container);
  return Boolean(view && searchPanelOpen(view.state));
};

/**
 * Opens or closes find in the editor inside `container`: "opened",
 * "closed", or null when there is no editor.
 */
export function toggleFindIn(container) {
  const view = editorIn(container);
  if (!view) return null;
  if (searchPanelOpen(view.state)) {
    closeSearchPanel(view);
    return "closed";
  }
  openSearchPanel(view);
  return "opened";
}

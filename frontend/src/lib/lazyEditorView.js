// Shared lazy loader for @codemirror/view so root-level editor listeners
// (EditorSelectionMenu, SelectionChefButton, sendAction) do not pull the
// codemirror chunk into Home startup. Clears the in-flight promise on
// rejection so a transient load failure never poisons retries.
let EditorViewCtor = null;
let loading = null;

export function getEditorView() {
  return EditorViewCtor;
}

export function findEditorView(el) {
  return EditorViewCtor ? EditorViewCtor.findFromDOM(el) : null;
}

export function loadEditorView() {
  if (EditorViewCtor) return Promise.resolve(EditorViewCtor);
  if (!loading) {
    loading = import("@codemirror/view").then(
      (mod) => {
        EditorViewCtor = mod.EditorView;
        return EditorViewCtor;
      },
      (err) => {
        loading = null;
        throw err;
      },
    );
  }
  return loading;
}

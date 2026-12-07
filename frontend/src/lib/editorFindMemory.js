// The find panel (⌘F) remembers its query per page and editor: closing the
// panel, moving to another pair or reopening the drawer keeps what was typed,
// so a find for "Cookie" in the Ledger's request editor is still "Cookie" in
// the next pair's request editor, and the response editor keeps its own.
// `findMemory(key)` gives an editor its memory; editors that share a key
// (the request editor of every pair on a page) share one query. The memory
// lasts while the app runs.
//
// CodeMirror makes each editor state's query from the selection, or empty
// when nothing is selected, and a new state (the editor's value changed, or
// the editor was made again) starts empty. When the panel opens with
// nothing selected, this puts the remembered query in its place; with a
// selection, it searches the selection with the remembered options (case,
// regexp, whole word) and replacement.
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { SearchQuery, getSearchQuery, search, searchPanelOpen, setSearchQuery } from "@codemirror/search";

const memory = new Map();

/** The query remembered under `key`, as a SearchQuery's spec, or undefined. */
export const recallFind = (key) => memory.get(key);

/** Remembers `spec` (a SearchQuery's fields) under `key`. */
export function rememberFind(key, spec) {
  const { search: text, caseSensitive, literal, regexp, wholeWord, replace } = spec;
  memory.set(key, { search: text, caseSensitive, literal, regexp, wholeWord, replace });
}

/** Forgets every remembered query (tests). */
export const forgetFinds = () => memory.clear();

// CodeMirror takes the selection as the query when it is short.
const selectionText = (state) => {
  const { main } = state.selection;
  return main.empty || main.to > main.from + 100 ? "" : state.sliceDoc(main.from, main.to);
};

/** The find panel's query memory for the editor that shares `key`. */
export function findMemory(key) {
  if (!key) return [];
  return [
    // Keeps the search field in the state from the start, so opening the
    // panel sets its query in a transaction this can extend.
    search(),
    EditorState.transactionExtender.of((tr) => {
      const remembered = memory.get(key);
      if (!remembered || searchPanelOpen(tr.startState)) return null;
      const opening = tr.effects.find((effect) => effect.is(setSearchQuery));
      if (!opening) return null;
      const selected = selectionText(tr.startState);
      const query = selected ? { ...remembered, search: opening.value.search } : remembered;
      return { effects: setSearchQuery.of(new SearchQuery(query)) };
    }),
    EditorView.updateListener.of((update) => {
      const changed = update.transactions.some((tr) => tr.effects.some((effect) => effect.is(setSearchQuery)));
      if (changed) rememberFind(key, getSearchQuery(update.state));
    }),
  ];
}

import { ensureSyntaxTree } from "@codemirror/language";

/**
 * `state` with its whole document parsed. A new state holds only what 20 ms
 * of parsing reached, and ensureSyntaxTree alone leaves the finished tree out
 * of it, so on a busy machine foldable() would read half a page.
 */
export function parsed(state) {
  ensureSyntaxTree(state, state.doc.length, 60_000);
  return state.update({}).state;
}

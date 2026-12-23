// Keeps an Armory template's Content-Length right while its body is typed in,
// as lengthFollows.js does for a message. The body counts as it is sent with
// every payload at its fallback (template.js): Marasi takes a length that is
// right for those as one to set for each request of an HTTP/2 run, and any
// other as wrong on purpose.
import { EditorState } from "@codemirror/state";
import { endingsAfter, textIn, textWith } from "./lineEndings.js";
import { withTemplateLength } from "./template.js";

const inDoc = (text) => text.replace(/\r\n/g, "\n").length;

/** The extension. `follows()` says whether to do this, `bodyOf(text)` gives { from }, where a template's body starts. */
export const templateLengthFollows = (follows, bodyOf) =>
  EditorState.transactionFilter.of((tr) => {
    if (!tr.docChanged || !follows()) return tr;
    const before = textIn(tr.startState);
    const { from } = bodyOf(before);
    const head = before.slice(0, from);
    if (!/\ncontent-length:/i.test(head)) return tr;
    const body = inDoc(head);
    let inBody = true;
    tr.changes.iterChanges((fromA) => (inBody &&= fromA >= body));
    if (!inBody) return tr;
    const after = textWith(tr.newDoc, endingsAfter(tr));
    // What is typed can't be part of the head, as a marker that goes on into the body is.
    if (!after.startsWith(head)) return tr;
    const now = withTemplateLength(head, before.slice(from), after.slice(from));
    if (now === head) return tr;
    let start = 0;
    while (head[start] === now[start]) start++;
    let end = 0;
    while (end < Math.min(head.length, now.length) - start && head.at(-1 - end) === now.at(-1 - end)) end++;
    const at = inDoc(head.slice(0, start));
    return [tr, { changes: { from: at, to: at + head.length - end - start, insert: now.slice(start, now.length - end) }, sequential: true }];
  });

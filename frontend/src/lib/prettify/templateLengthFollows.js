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
    const clMatch = /\ncontent-length:[^\r\n]*/i.exec(head);
    if (!clMatch) return tr;
    const body = inDoc(head);
    const clFrom = inDoc(head.slice(0, clMatch.index + 1));
    const clTo = clFrom + clMatch[0].length - 1;
    let hasBodyChange = false;
    let invalidHeadChange = false;
    tr.changes.iterChanges((fromA, toA) => {
      if (fromA >= body) hasBodyChange = true;
      else if (toA >= body || (fromA <= clTo && toA >= clFrom)) invalidHeadChange = true;
    });
    if (!hasBodyChange || invalidHeadChange) return tr;
    const after = textWith(tr.newDoc, endingsAfter(tr));
    const { from: afterFrom } = bodyOf(after);
    const afterHead = after.slice(0, afterFrom);
    // What is typed can't cross into the body, as a marker that goes on into the body does.
    if (inDoc(afterHead) !== tr.changes.mapPos(body, -1)) return tr;
    const now = withTemplateLength(afterHead, before.slice(from), after.slice(afterFrom));
    if (now === afterHead) return tr;
    let start = 0;
    while (afterHead[start] === now[start]) start++;
    let end = 0;
    while (end < Math.min(afterHead.length, now.length) - start && afterHead.at(-1 - end) === now.at(-1 - end)) end++;
    const at = inDoc(afterHead.slice(0, start));
    return [tr, { changes: { from: at, to: at + afterHead.length - end - start, insert: now.slice(start, now.length - end) }, sequential: true }];
  });

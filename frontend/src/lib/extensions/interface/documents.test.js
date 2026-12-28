import { test } from "node:test";
import assert from "node:assert/strict";
import { parse } from "parse5";
import { innerDocument, outerDocument, POLICY } from "./documents.js";

const elements = (node, name) => [...(node.nodeName === name ? [node] : []), ...(node.childNodes ?? []).flatMap((child) => elements(child, name))];
const attr = (node, name) => node.attrs.find((a) => a.name === name)?.value;

// HTML that would take an injection into its own head out of effect.
const tricks = {
  "a head in a comment": "<!-- <head> --><script>one()</script>",
  "a script before the head": "<script>one()</script><head></head>",
  "a doctype, html and head of its own": '<!doctype html><html lang="en" data-x="&quot;>"><head><script>one()</script></head><body class="b">Hi</body></html>',
  "no tags": "Hi",
};
for (const [what, html] of Object.entries(tricks)) {
  test(`the policy and the SDK come before the interface's own code, with ${what}`, () => {
    const outer = parse(outerDocument({ inner: innerDocument({ html, sdk: 'sdk("</script><!--")', key: "k" }), relay: "relay()", key: "k" }));
    const [frame] = elements(outer, "iframe");
    assert.equal(attr(frame, "sandbox"), "allow-scripts");
    assert.equal(attr(elements(outer, "meta")[1], "content"), POLICY);
    const inner = parse(attr(frame, "srcdoc"));
    const [head] = elements(inner, "head");
    assert.deepEqual(head.childNodes.slice(0, 3).map((n) => n.nodeName), ["meta", "meta", "script"]);
    assert.equal(attr(head.childNodes[1], "content"), POLICY);
    const scripts = elements(inner, "script").map((s) => s.childNodes[0].value);
    assert.deepEqual(scripts, ['sdk("\\x3C/script>\\x3C!--")', ...(html.includes("one()") ? ["one()"] : [])]);
  });
}

test("the interface's own html and body attributes stay", () => {
  const inner = parse(innerDocument({ html: tricks["a doctype, html and head of its own"], sdk: "", key: "k" }));
  assert.equal(attr(elements(inner, "html")[0], "lang"), "en");
  assert.equal(attr(elements(inner, "body")[0], "class"), "b");
});

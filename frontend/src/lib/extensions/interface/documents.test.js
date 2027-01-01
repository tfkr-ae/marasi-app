import { test } from "node:test";
import assert from "node:assert/strict";
import { parse } from "parse5";
import { innerDocument, POLICY, viewDocument } from "./documents.js";

const THEME = { mode: "dark", text_scale: 1.125, highlights: { 1: "#ef4444" }, compact: false };
const inside = (more) => innerDocument({ html: "", sdk: "", theme: THEME, key: "k", ...more });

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
    const inner = parse(inside({ html, sdk: 'sdk("</script><!--")' }));
    const [head] = elements(inner, "head");
    assert.deepEqual(head.childNodes.slice(0, 3).map((n) => n.nodeName), ["meta", "meta", "script"]);
    assert.equal(attr(head.childNodes[1], "content"), POLICY);
    const scripts = elements(inner, "script").map((s) => s.childNodes[0].value);
    assert.deepEqual(scripts, ['sdk("\\x3C/script>\\x3C!--")', ...(html.includes("one()") ? ["one()"] : [])]);
  });
}

test("the interface's own html and body attributes stay", () => {
  const inner = parse(inside({ html: tricks["a doctype, html and head of its own"] }));
  assert.equal(attr(elements(inner, "html")[0], "lang"), "en");
  assert.equal(attr(elements(inner, "body")[0], "class"), "b");
});

test("the app's look is there before the interface's own code, with its styles", () => {
  const inner = parse(inside({ html: tricks["a doctype, html and head of its own"], css: "b{}" }));
  assert.equal(attr(elements(inner, "html")[0], "data-m-theme"), "dark");
  assert.deepEqual(elements(inner, "head")[0].childNodes.slice(2).map((n) => n.nodeName), ["style", "style", "script", "script"]);
  assert.deepEqual(elements(inner, "style").map((s) => s.childNodes[0].value), ["b{}", ":root{--m-scale:1.125;--m-highlight-1:#ef4444;}"]);
  assert.deepEqual(JSON.parse(attr(elements(inner, "script")[0], "data-theme")), THEME);
});

test("without the styles there is no CSS, and the SDK still knows the look", () => {
  const inner = parse(inside({}));
  assert.deepEqual(elements(inner, "style"), []);
  assert.deepEqual(JSON.parse(attr(elements(inner, "script")[0], "data-theme")), THEME);
});

test("the app's own page in a view has the policy before anything else", () => {
  const view = parse(viewDocument({ relay: 'relay("</script>")', key: "k", background: "rgb(1, 2, 3)" }));
  assert.equal(attr(elements(view, "meta")[1], "content"), POLICY);
  assert.deepEqual(elements(view, "script").map((s) => [attr(s, "data-key"), s.childNodes[0].value]), [["k", 'relay("\\x3C/script>")']]);
});

test("the opt-in editor bundle is injected only when provided, before the SDK and rig code", () => {
  const plain = parse(inside({ html: "<script>rig()</script>", sdk: "sdk()" }));
  assert.deepEqual(elements(plain, "script").map((s) => s.childNodes[0].value), ["sdk()", "rig()"]);

  const withEditor = parse(inside({ html: "<script>rig()</script>", sdk: "sdk()", editor: 'editor("</script><!--")' }));
  assert.deepEqual(elements(withEditor, "script").map((s) => s.childNodes[0].value), ['editor("\\x3C/script>\\x3C!--")', "sdk()", "rig()"]);
});

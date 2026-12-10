import { test } from "node:test";
import assert from "node:assert/strict";
import { pairMenuAt, withPairItems, wrapPairActions } from "./pairEditorMenu.js";

// A tiny element tree: closest() climbs `parentElement` to a marked node.
function el(marked = false, parent = null) {
  const node = {
    parentElement: parent,
    marked,
    closest(selector) {
      assert.equal(selector, "[data-pair-menu]");
      for (let at = this; at; at = at.parentElement) if (at.marked) return at;
      return null;
    },
  };
  return node;
}

test("a right-click asks the nearest marked element's provider", () => {
  const outer = el(true);
  const inner = el(true, outer);
  const editor = el(false, el(false, inner));
  const providers = new Map([
    [outer, () => ({ items: [{ id: "outer" }] })],
    [inner, () => ({ items: [{ id: "inner" }] })],
  ]);
  assert.equal(pairMenuAt(editor, (node) => providers.get(node)).items[0].id, "inner");
});

test("a provider with no pair on show gives no menu, and outside any there is none", () => {
  const host = el(true);
  assert.equal(pairMenuAt(el(false, host), () => () => null), null);
  assert.equal(pairMenuAt(el(false, host), () => () => ({ items: [] })), null);
  assert.equal(pairMenuAt(el(false), () => undefined), null);
  assert.equal(pairMenuAt(null), null);
});

test("the pair's actions are wrapped, submenus and swatches included", () => {
  const items = wrapPairActions([
    { id: "copy", label: "Copy", sub: [{ id: "c-url", action: { type: "copy", what: "urls" } }] },
    "sep",
    { heading: "Order" },
    { id: "highlight", swatches: [{ id: "h-1", action: { type: "highlight", number: 1 } }] },
  ]);
  assert.equal(items[0].id, "pair-copy");
  assert.deepEqual(items[0].sub[0].action, { type: "pair", action: { type: "copy", what: "urls" } });
  assert.equal(items[1], "sep");
  assert.deepEqual(items[2], { heading: "Order" });
  assert.deepEqual(items[3].swatches[0].action, { type: "pair", action: { type: "highlight", number: 1 } });
});

test("the pair's items follow the editor's own after a divider", () => {
  const own = [{ id: "copy", action: { type: "copy" } }];
  const pair = [{ id: "launch", action: { type: "launch" } }];
  assert.deepEqual(
    withPairItems(own, pair).map((item) => (item === "sep" ? item : item.id)),
    ["copy", "sep", "pair-launch"],
  );
  assert.deepEqual(withPairItems([], pair).map((item) => item.id), ["pair-launch"]);
  assert.equal(withPairItems(own, null), own);
});

test("when the selection offers Send to CyberChef, the pair's duplicate Send to CyberChef is dropped", () => {
  const selectionItems = [
    { id: "copy", action: { type: "copy" } },
    { id: "chef", label: "Send to CyberChef", action: { type: "send-to-chef", target: "new" }, sub: [] },
  ];
  const pairItems = [
    { id: "launchpad", action: { type: "new-launchpad" } },
    { id: "drawing", sub: [] },
    { id: "chef", label: "Send to CyberChef", action: { type: "send-to-chef", target: "new" }, sub: [] },
    { id: "copy", sub: [] },
  ];
  assert.deepEqual(
    withPairItems(selectionItems, pairItems).map((item) => (item === "sep" ? item : item.id)),
    ["copy", "chef", "sep", "pair-launchpad", "pair-drawing", "pair-copy"],
  );
  // Without a selection (no editor chef item), the pair's Send to CyberChef stays.
  assert.deepEqual(
    withPairItems([], pairItems).map((item) => item.id),
    ["pair-launchpad", "pair-drawing", "pair-chef", "pair-copy"],
  );
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { trackFocusedSide } from "./focusedSide.js";

// The parts of the DOM the tracker reads: elements with ancestors, and the
// events a browser sends when a click or a key moves the focus.
class Element {
  constructor(parent = null, { side, dialog = false } = {}) {
    Object.assign(this, { parent, dialog, isConnected: true, drawn: true, dataset: side ? { paneSide: side } : {} });
  }
  closest(selector) {
    const found = selector === "dialog" ? this.dialog : Boolean(this.dataset.paneSide);
    return found ? this : (this.parent?.closest(selector) ?? null);
  }
  getClientRects() {
    return this.drawn ? [{}] : [];
  }
}

function setup(t) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const doc = new EventTarget();
  const body = new Element();
  doc.body = doc.activeElement = body;
  doc.hasFocus = () => true;
  const send = (type, target, relatedTarget = null) => {
    const event = new Event(type);
    Object.defineProperties(event, { target: { value: target }, relatedTarget: { value: relatedTarget } });
    doc.dispatchEvent(event);
  };
  const focus = (next) => {
    const last = doc.activeElement;
    if (last === next) return;
    doc.activeElement = next;
    if (last !== body) send("focusout", last, next === body ? null : next);
    if (next !== body) send("focusin", next);
  };
  const page = new Element(body);
  const request = new Element(page, { side: "request" });
  const response = new Element(page, { side: "response" });
  const tracker = trackFocusedSide(doc);
  t.after(tracker.stop);
  return {
    doc,
    body,
    page,
    request,
    response,
    editor: { request: new Element(request), response: new Element(response) },
    side: () => (t.mock.timers.tick(1), tracker.side()),
    focus,
    // A click, moving the focus to `to`: WebKit gives a clicked button none.
    click(target, to) {
      send("mousedown", target);
      focus(to);
      send("mouseup", target);
    },
  };
}

test("no pane has the focus to begin with", (t) => {
  assert.equal(setup(t).side(), null);
});

test("the pane with the focused editor", (t) => {
  const { side, focus, editor } = setup(t);
  focus(editor.request);
  assert.equal(side(), "request");
  focus(editor.response);
  assert.equal(side(), "response");
});

test("a clicked button's pane, whether the browser focuses the button or nothing", (t) => {
  const { side, focus, click, editor, response, body } = setup(t);
  const button = new Element(response);
  focus(editor.request);
  click(button, body);
  assert.equal(side(), "response");
  focus(editor.request);
  click(button, button);
  assert.equal(side(), "response");
});

test("a clicked button's pane, when the browser focuses an ancestor of both panes", (t) => {
  const { side, click, response, page } = setup(t);
  click(new Element(response), page);
  assert.equal(side(), "response");
});

test("none once the focus or a click goes outside the panes", (t) => {
  const { side, focus, click, editor, page, body } = setup(t);
  focus(editor.request);
  focus(new Element(page));
  assert.equal(side(), null);
  focus(editor.request);
  click(new Element(page), body);
  assert.equal(side(), null);
});

test("none once Escape takes the focus out of the editor", (t) => {
  const { side, focus, editor, body } = setup(t);
  focus(editor.response);
  focus(body);
  assert.equal(side(), null);
});

test("the same pane while the Marasi menu is open and after it closes", (t) => {
  const { side, focus, click, editor, body, response } = setup(t);
  const search = new Element(new Element(body, { dialog: true }));
  focus(editor.request);
  focus(search);
  assert.equal(side(), "request");
  click(search, search);
  focus(editor.request);
  assert.equal(side(), "request");
  // Nothing had the focus: WebKit after a click on a pane's button.
  click(new Element(response), body);
  focus(search);
  focus(body);
  assert.equal(side(), "response");
});

test("the same pane when its editor goes, as when the skeleton shows", (t) => {
  const { doc, side, focus, editor, body } = setup(t);
  focus(editor.response);
  editor.response.isConnected = false;
  focus(body);
  assert.equal(doc.activeElement, body);
  assert.equal(side(), "response");
});

test("the same pane when the window loses the focus", (t) => {
  const { doc, side, focus, editor, body } = setup(t);
  focus(editor.request);
  doc.hasFocus = () => false;
  focus(body);
  assert.equal(side(), "request");
});

test("none when the pane is hidden, gone, or shows something else", (t) => {
  const { side, focus, editor, response } = setup(t);
  focus(editor.response);
  response.drawn = false;
  assert.equal(side(), null);
  response.drawn = true;
  assert.equal(side(), "response");
  delete response.dataset.paneSide;
  assert.equal(side(), null);
  response.dataset.paneSide = "response";
  response.isConnected = false;
  assert.equal(side(), null);
});

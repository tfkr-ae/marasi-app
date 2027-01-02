// Unit tests for opt-in editor stack: bridge `ui.diff` (worker delegation +
// abort on close), `editor_not_enabled` guards, and `createPairViewRuntime`
// across desktop, wide-touch overlay, phone unified swipe, lazy offscreen
// updates, `on_back`, and `load_pair` stale cancellation.
import { test } from "node:test";
import assert from "node:assert/strict";
import { writable } from "svelte/store";
import { openInterface, refusalOf } from "./testKit.js";
import { createPairViewRuntime } from "./sdk/pairViewRuntime.js";

class FakeStyle {
  cssText = "";
  background = "";
  transform = "";
  transition = "";
  willChange = "";
  opacity = "";
}

class FakeElement {
  nodeType = 1;
  children = [];
  parentElement = null;
  ownerDocument = null;
  dataset = {};
  style = new FakeStyle();
  attributes = new Map();
  listeners = new Map();
  hidden = false;
  inert = false;
  disabled = false;
  tabIndex = -1;
  className = "";
  title = "";
  type = "";
  clientWidth = 390;
  _text = "";
  _rect = { left: 0, top: 0, right: 390, bottom: 600, width: 390, height: 600 };

  constructor(tag, doc, ns = null) {
    this.localName = tag.toLowerCase();
    this.tagName = tag.toUpperCase();
    this.namespaceURI = ns;
    this.ownerDocument = doc;
  }

  get firstChild() {
    return this.children[0] ?? null;
  }
  get textContent() {
    if (!this.children.length) return this._text;
    return this._text + this.children.map((c) => c.textContent).join("");
  }
  set textContent(v) {
    this.children = [];
    this._text = String(v ?? "");
  }
  appendChild(child) {
    if (child.parentElement) child.remove();
    child.parentElement = this;
    this.children.push(child);
    return child;
  }
  insertBefore(child, ref) {
    if (child.parentElement) child.remove();
    child.parentElement = this;
    const idx = ref ? this.children.indexOf(ref) : -1;
    if (idx >= 0) this.children.splice(idx, 0, child);
    else this.children.push(child);
    return child;
  }
  removeChild(child) {
    const i = this.children.indexOf(child);
    if (i >= 0) {
      this.children.splice(i, 1);
      child.parentElement = null;
    }
    return child;
  }
  remove() {
    this.parentElement?.removeChild(this);
  }
  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }
  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }
  hasAttribute(name) {
    return this.attributes.has(name);
  }
  removeAttribute(name) {
    this.attributes.delete(name);
  }
  contains(other) {
    for (let el = other; el; el = el.parentElement) if (el === this) return true;
    return false;
  }
  matches(sel) {
    const eq = /^\[([\w-]+)="([^"]*)"\]$/.exec(sel);
    if (eq) return this.getAttribute(eq[1]) === eq[2];
    const only = /^\[([\w-]+)\]$/.exec(sel);
    if (only) return this.hasAttribute(only[1]);
    return this.localName === sel.toLowerCase();
  }
  querySelector(sel) {
    for (const c of this.children) {
      if (c.matches(sel)) return c;
      const d = c.querySelector(sel);
      if (d) return d;
    }
    return null;
  }
  querySelectorAll(sel) {
    const out = [];
    for (const c of this.children) {
      if (c.matches(sel)) out.push(c);
      out.push(...c.querySelectorAll(sel));
    }
    return out;
  }
  getBoundingClientRect() {
    return this._rect;
  }
  addEventListener(type, fn, opts) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push({ fn, opts });
  }
  removeEventListener(type, fn) {
    const list = this.listeners.get(type);
    if (!list) return;
    const i = list.findIndex((e) => e.fn === fn);
    if (i >= 0) list.splice(i, 1);
  }
  dispatchEvent(event) {
    event.target ??= this;
    event.preventDefault ??= () => (event.defaultPrevented = true);
    for (const { fn } of [...(this.listeners.get(event.type) ?? [])]) fn(event);
    return !event.defaultPrevented;
  }
}

test("non-editor rigs throw editor_not_enabled for create_editor, create_diff, and create_pair_view", async (t) => {
  const kit = await openInterface();
  t.after(kit.close);
  await kit.marasi.ready();
  const host = { nodeType: 1 };
  for (const name of ["create_editor", "create_diff", "create_pair_view"]) {
    assert.throws(() => kit.marasi.ui[name](host, {}), { code: "editor_not_enabled" });
  }
});

test("bridge ui.diff delegates to app.page.diff and aborts in-flight work on close", async (t) => {
  let aborted = false;
  let received = null;
  const kit = await openInterface({
    app: {
      page: {
        toastStore: { trigger: () => "1", close() {} },
        modalStore: writable([]),
        diff(a, b, { signal }) {
          received = { a, b };
          if (a === "hang") {
            return new Promise((_resolve, reject) => {
              signal.addEventListener("abort", () => {
                aborted = true;
                reject(signal.reason);
              });
            });
          }
          return Promise.resolve({ changes: [{ fromA: 0, toA: 1, fromB: 0, toB: 1 }], precise: true, coarse: false, changedLines: 1 });
        },
      },
    },
  });
  t.after(kit.close);
  await kit.marasi.ready();

  // Send ui.diff directly over the port (as editorRuntime's bridge does).
  const send = (op, ...args) =>
    new Promise((resolve, reject) => {
      const id = Math.floor(Math.random() * 1e9);
      const onMsg = ({ data }) => {
        if (data?.id !== id) return;
        kit.port.removeEventListener("message", onMsg);
        if (data.error) reject(Object.assign(new Error(data.error.message), { code: data.error.code }));
        else resolve(data.result);
      };
      kit.port.addEventListener("message", onMsg);
      kit.port.postMessage({ id, op, args });
    });

  const res = await send("ui.diff", "a\n", "b\n");
  assert.deepEqual(received, { a: "a\n", b: "b\n" });
  assert.equal(res.changedLines, 1);

  const bad = await refusalOf(send("ui.diff", 123, "b"));
  assert.equal(bad.code, "invalid_argument");

  // Trigger a hanging diff and close the bridge -> signal aborts cleanly.
  send("ui.diff", "hang", "b").catch(() => {});
  await new Promise((r) => setTimeout(r, 10));
  kit.close();
  assert.equal(aborted, true);
});

test("createPairViewRuntime adapts across desktop, wide-touch overlay, and phone stage with lazy panes, on_back, and load_pair", async () => {
  let clock = 0;
  const rafs = [];
  const themeListeners = new Set();
  const backHandlers = [];
  let currentTheme = {
    mode: "light",
    compact: false,
    mobile: false,
    highlights: { 3: "#eab308" },
  };

  const doc = {
    createElement: (tag) => new FakeElement(tag, doc),
    createElementNS: (ns, tag) => new FakeElement(tag, doc, ns),
  };
  doc.body = new FakeElement("body", doc);

  const win = {
    document: doc,
    performance: { now: () => clock },
    requestAnimationFrame: (fn) => (rafs.push(fn), rafs.length),
    cancelAnimationFrame: () => {},
    setTimeout: (fn) => (fn(), 1),
    clearTimeout: () => {},
  };

  const editors = [];
  function fakeCreateEditor(container, cfg) {
    const slot = doc.createElement("div");
    let value = cfg.value ?? "";
    let title = cfg.header?.title ?? "";
    const calls = [];
    const ed = {
      calls,
      get_value: () => value,
      set_value(v, opts) {
        value = v;
        calls.push({ value: v, opts });
      },
      set_title(t) {
        title = t;
      },
      getTitle: () => title,
      get header_slot() {
        return slot;
      },
      destroy() {
        ed.destroyed = true;
      },
    };
    editors.push(ed);
    container.appendChild(slot);
    return ed;
  }

  let resolveFirstLoad;
  let loadCount = 0;
  const pairBridge = {
    theme: () => currentTheme,
    onTheme: (cb) => {
      themeListeners.add(cb);
      return () => themeListeners.delete(cb);
    },
    onBack: (cb) => {
      backHandlers.push(cb);
      return () => {
        const i = backHandlers.indexOf(cb);
        if (i >= 0) backHandlers.splice(i, 1);
      };
    },
    getPair(id) {
      loadCount++;
      if (id === "pair-1") {
        return new Promise((resolve) => {
          resolveFirstLoad = () =>
            resolve({
              id: "pair-1",
              number: 1,
              highlight: 3,
              request: { method: "GET", host: "old.example", path: "/old", raw: new TextEncoder().encode("GET /old HTTP/1.1") },
              response: { status_code: 200, raw: new TextEncoder().encode("HTTP/1.1 200 OK") },
            });
        });
      }
      return Promise.resolve({
        id: "pair-2",
        number: 2,
        highlight: 3,
        request: { method: "POST", host: "api.example", path: "/new", raw: new TextEncoder().encode("POST /new HTTP/1.1") },
        response: { status_code: 201, raw: new TextEncoder().encode("HTTP/1.1 201 Created") },
      });
    },
  };

  const host = doc.createElement("div");
  doc.body.appendChild(host);
  const leftStore = writable(false);
  const actionLog = [];
  const stepLog = [];
  const maxLog = [];
  let closed = false;

  const pv = createPairViewRuntime(
    host,
    {
      command_strip: {
        title: "Initial",
        highlight: "#ef4444",
        step: { on_step: (d) => stepLog.push(d) },
        maximisable: true,
        on_maximise: (m) => maxLog.push(m),
        on_close: () => (closed = true),
      },
      left_rail: {
        label: "Details",
        store: leftStore,
        actions: [{ id: "note", label: "Note", icon: "pencil", group: "view" }],
        on_action: (id) => actionLog.push(["left", id]),
        custom_expanded: true,
      },
      right_rail: {
        label: "Actions",
        actions: [{ id: "replay", label: "Replay", icon: "play", shortcut: "R" }],
        on_action: (id) => actionLog.push(["right", id]),
      },
      extra_panes: [{ id: "diff", label: "Diff", position: "after" }],
    },
    { create_editor: fakeCreateEditor, win, bridge: pairBridge },
  );

  // Desktop inline rails: left starts collapsed, toggling expands inline.
  const root = host.querySelector("[data-m-pair-view]");
  assert.equal(root.getAttribute("data-mode"), "desktop");
  assert.ok(pv.command_slot);
  assert.ok(pv.left_rail_body);
  assert.ok(pv.right_rail_body);
  assert.ok(pv.extra_pane("diff"));

  host.querySelector('[data-m-pv-corner="left"]').dispatchEvent({ type: "click" });
  assert.equal(host.querySelector('[data-m-pv-column="left"]').hidden, false);
  assert.equal(host.querySelector('[data-m-pv-rail="left"]').hidden, true);

  // Command strip step / maximise / close buttons work.
  host.querySelector('[data-m-pv-win-btn="next"]').dispatchEvent({ type: "click" });
  host.querySelector('[data-m-pv-win-btn="maximise"]').dispatchEvent({ type: "click" });
  host.querySelector('[data-m-pv-win-btn="close"]').dispatchEvent({ type: "click" });
  assert.deepEqual(stepLog, [1]);
  assert.deepEqual(maxLog, [true]);
  assert.equal(closed, true);

  // Switch to wide-touch: both 32px rails stay anchored, overlay column uses translate3d.
  currentTheme = { ...currentTheme, mobile: true, compact: false };
  for (const cb of themeListeners) cb(currentTheme);
  assert.equal(root.getAttribute("data-mode"), "wide-touch");
  assert.equal(host.querySelector('[data-m-pv-rail="left"]').hidden, false);
  assert.equal(host.querySelector('[data-m-pv-column="left"]').getAttribute("data-overlay"), "wide");

  // Switch to phone (`compact: true`): mutual exclusion + lazy offscreen response update!
  currentTheme = { ...currentTheme, mobile: true, compact: true };
  for (const cb of themeListeners) cb(currentTheme);
  assert.equal(root.getAttribute("data-mode"), "compact");
  pv.set_rail_expanded("right", true);
  assert.equal(host.querySelector('[data-m-pv-column="left"]').inert, true);
  assert.equal(host.querySelector('[data-m-pv-column="right"]').inert, false);

  // Android Back closes open right slide-over panel without leaving.
  assert.equal(backHandlers[0](), true);
  assert.equal(host.querySelector('[data-m-pv-column="right"]').inert, true);
  assert.equal(backHandlers[0](), false);

  // Lazy offscreen update: active pane is "request", so setting pair updates request now and defers response.
  const reqCallsBefore = editors[0].calls.length;
  const resCallsBefore = editors[1].calls.length;
  pv.set_pair({ request: "GET /lazy", response: "HTTP/1.1 200 Lazy" });
  assert.equal(editors[0].calls.length, reqCallsBefore + 1);
  assert.equal(editors[1].calls.length, resCallsBefore, "offscreen response editor should defer update on phone");

  // Switching to response flushes pending update immediately!
  pv.set_active_pane("response");
  assert.equal(editors[1].calls.length, resCallsBefore + 1);
  assert.equal(editors[1].get_value(), "HTTP/1.1 200 Lazy");

  // load_pair monotonic stale cancellation: pair-2 resolves before pair-1, then pair-1 resolves late and is ignored.
  const p1 = pv.load_pair("pair-1");
  const p2 = pv.load_pair("pair-2");
  await p2;
  resolveFirstLoad();
  await p1;
  assert.equal(loadCount, 2);
  assert.equal(host.querySelector("[data-m-pv-title]").textContent, "#2 POST 201 api.example/new");
  assert.equal(host.querySelector("[data-m-pv-stripe]").style.background, "#eab308");
  assert.equal(editors[1].get_value(), "HTTP/1.1 201 Created");

  // Destroy cleans up both editors and DOM.
  pv.destroy();
  assert.equal(editors[0].destroyed, true);
  assert.equal(editors[1].destroyed, true);
  assert.equal(host.children.length, 0);
  assert.equal(backHandlers.length, 0);
});

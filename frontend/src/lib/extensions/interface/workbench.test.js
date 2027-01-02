// Unit tests for base SDK workbench primitives: `marasi.ui.icon`, `create_split`,
// `create_dock`, and `create_pager`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { writable } from "svelte/store";
import { dock } from "./sdk/parts/dock.js";
import { ICON_NAMES, icons } from "./sdk/parts/icons.js";
import { pager } from "./sdk/parts/pager.js";
import { split } from "./sdk/parts/split.js";

class FakeStyle {
  #props = new Map();
  cssText = "";
  flexBasis = "";
  transform = "";
  transition = "";
  willChange = "";
  clipPath = "";
  display = "";
  width = "";
  opacity = "";
  marginLeft = "";
  marginRight = "";
  position = "";
  zIndex = "";
  flexShrink = "";
  setProperty(name, value) {
    this.#props.set(name, String(value));
  }
  getPropertyValue(name) {
    return this.#props.get(name) ?? "";
  }
  removeProperty(name) {
    this.#props.delete(name);
  }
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
  _text = "";
  _rect = { left: 0, top: 0, right: 1000, bottom: 600, width: 1000, height: 600 };
  focused = false;

  constructor(tag, doc, ns = null) {
    this.localName = tag.toLowerCase();
    this.tagName = tag.toUpperCase();
    this.namespaceURI = ns;
    this.ownerDocument = doc;
  }

  get isConnected() {
    let el = this;
    while (el) {
      if (el === this.ownerDocument?.body) return true;
      el = el.parentElement;
    }
    return false;
  }

  get firstChild() {
    return this.children[0] ?? null;
  }

  get textContent() {
    if (this.children.length === 0) return this._text;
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
  removeChild(child) {
    const idx = this.children.indexOf(child);
    if (idx >= 0) {
      this.children.splice(idx, 1);
      child.parentElement = null;
    }
    return child;
  }
  remove() {
    this.parentElement?.removeChild(this);
  }

  setAttribute(name, value) {
    const str = String(value);
    this.attributes.set(name, str);
    if (name.startsWith("data-")) {
      const camel = name.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      this.dataset[camel] = str;
    }
  }
  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }
  hasAttribute(name) {
    return this.attributes.has(name);
  }
  removeAttribute(name) {
    this.attributes.delete(name);
    if (name.startsWith("data-")) {
      const camel = name.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      delete this.dataset[camel];
    }
  }

  matches(sel) {
    if (sel.includes(",")) return sel.split(",").some((s) => this.matches(s.trim()));
    if (sel === '[role="tab"]') return this.getAttribute("role") === "tab";
    if (sel === "[data-dock-pick]") return this.hasAttribute("data-dock-pick");
    const attrEq = /^\[([\w-]+)="([^"]*)"\]$/.exec(sel);
    if (attrEq) return this.getAttribute(attrEq[1]) === attrEq[2];
    const attrOnly = /^\[([\w-]+)\]$/.exec(sel);
    if (attrOnly) return this.hasAttribute(attrOnly[1]);
    return this.localName === sel.toLowerCase();
  }

  closest(sel) {
    for (let el = this; el; el = el.parentElement) {
      if (el.matches(sel)) return el;
    }
    return null;
  }

  contains(other) {
    for (let el = other; el; el = el.parentElement) {
      if (el === this) return true;
    }
    return false;
  }

  querySelector(sel) {
    for (const child of this.children) {
      if (child.matches(sel)) return child;
      const deep = child.querySelector(sel);
      if (deep) return deep;
    }
    return null;
  }

  querySelectorAll(sel) {
    const out = [];
    for (const child of this.children) {
      if (child.matches(sel)) out.push(child);
      out.push(...child.querySelectorAll(sel));
    }
    return out;
  }

  getBoundingClientRect() {
    return this._rect;
  }

  focus() {
    this.focused = true;
    if (this.ownerDocument) this.ownerDocument.activeElement = this;
  }

  addEventListener(type, fn, opts) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push({ fn, opts });
  }
  removeEventListener(type, fn) {
    const list = this.listeners.get(type);
    if (!list) return;
    const idx = list.findIndex((e) => e.fn === fn);
    if (idx >= 0) list.splice(idx, 1);
  }
  dispatchEvent(event) {
    event.target ??= this;
    event.currentTarget = this;
    event.preventDefault ??= () => (event.defaultPrevented = true);
    event.stopPropagation ??= () => (event.propagationStopped = true);
    for (const { fn } of [...(this.listeners.get(event.type) ?? [])]) {
      fn(event);
    }
    if (event.bubbles && !event.propagationStopped && this.parentElement) {
      this.parentElement.dispatchEvent(event);
    }
    return !event.defaultPrevented;
  }
}

function createFakeEnv(initialTheme = {}) {
  let clock = 0;
  let nextTimerId = 1;
  const timers = new Map();
  let nextRafId = 1;
  const rafs = new Map();
  const winListeners = new Map();
  const themeListeners = new Set();
  const backHandlers = [];
  let editorSelected = false;

  let currentTheme = {
    mode: "light",
    text_scale: 1,
    highlights: {},
    compact: false,
    mobile: false,
    editor_prefs: {
      wrap_mode: "auto",
      prettify_request: true,
      prettify_response: true,
      wrap_request: true,
      wrap_response: true,
    },
    ...initialTheme,
  };

  const doc = {
    activeElement: null,
    createElement(tag) {
      return new FakeElement(tag, doc);
    },
    createElementNS(ns, tag) {
      return new FakeElement(tag, doc, ns);
    },
  };
  doc.body = new FakeElement("body", doc);

  const win = {
    document: doc,
    performance: { now: () => clock },
    requestAnimationFrame(fn) {
      const id = nextRafId++;
      rafs.set(id, fn);
      return id;
    },
    cancelAnimationFrame(id) {
      rafs.delete(id);
    },
    setTimeout(fn, ms = 0) {
      const id = nextTimerId++;
      timers.set(id, { fn, at: clock + ms });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    addEventListener(type, fn, opts) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push({ fn, opts });
    },
    removeEventListener(type, fn) {
      const list = winListeners.get(type);
      if (!list) return;
      const idx = list.findIndex((e) => e.fn === fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchEvent(event) {
      for (const { fn } of [...(winListeners.get(event.type) ?? [])]) fn(event);
    },
  };

  const internal = {
    hasEditorSelection: () => editorSelected,
  };

  const iconPart = icons(null, win).ui;
  const splitPart = split(null, win).ui;
  const dockPart = dock(null, win).ui;
  const pagerPart = pager(null, win, { internal }).ui;

  win.marasi = {
    ui: {
      get theme() {
        return currentTheme;
      },
      on_theme(cb) {
        themeListeners.add(cb);
        return () => themeListeners.delete(cb);
      },
      on_back(cb) {
        backHandlers.push(cb);
        return () => {
          const i = backHandlers.indexOf(cb);
          if (i >= 0) backHandlers.splice(i, 1);
        };
      },
      ...iconPart,
      ...splitPart,
      ...dockPart,
      ...pagerPart,
    },
  };

  return {
    win,
    doc,
    ui: win.marasi.ui,
    setTheme(patch) {
      currentTheme = { ...currentTheme, ...patch };
      for (const cb of [...themeListeners]) cb(currentTheme);
    },
    setEditorSelected(on) {
      editorSelected = on;
    },
    pressBack() {
      for (const fn of [...backHandlers].reverse()) {
        if (fn() === true) return true;
      }
      return false;
    },
    flushRaf() {
      const pending = [...rafs.entries()];
      rafs.clear();
      for (const [, fn] of pending) fn(clock);
    },
    advance(ms) {
      clock += ms;
      for (const [id, t] of [...timers.entries()]) {
        if (t.at <= clock) {
          timers.delete(id);
          t.fn();
        }
      }
    },
    winListenerCount(type) {
      return winListeners.get(type)?.length ?? 0;
    },
  };
}

// ---- marasi.ui.icon ----

test("marasi.ui.icon renders every IconName declared in marasi.d.ts safely via createElementNS", () => {
  const dts = readFileSync(new URL("./sdk/marasi.d.ts", import.meta.url), "utf8");
  const sf = ts.createSourceFile("marasi.d.ts", dts, ts.ScriptTarget.Latest, true);
  let iconType = null;
  sf.forEachChild(function visit(node) {
    if (ts.isTypeAliasDeclaration(node) && node.name.text === "IconName") iconType = node;
    else ts.forEachChild(node, visit);
  });
  assert.ok(iconType && ts.isUnionTypeNode(iconType.type), "IconName must be a string literal union");
  const declaredNames = iconType.type.types.map((t) => t.literal.text).sort();
  assert.deepEqual(declaredNames, [...ICON_NAMES]);

  const { ui } = createFakeEnv();
  for (const name of ICON_NAMES) {
    const svg = ui.icon(name, { size: 16 });
    assert.equal(svg.namespaceURI, "http://www.w3.org/2000/svg");
    assert.equal(svg.getAttribute("width"), "16");
    assert.equal(svg.getAttribute("height"), "16");
    assert.equal(svg.getAttribute("stroke-width"), "2");
    assert.equal(svg.getAttribute("aria-hidden"), "true");
    assert.ok(svg.children.length >= 1, `${name} should have SVG geometry`);
  }
  assert.equal(ui.icon("sparkles").getAttribute("width"), "14");
  assert.throws(() => ui.icon("not-an-icon"), { code: "invalid_argument" });
  assert.throws(() => ui.icon("sparkles", { size: -1 }), { code: "invalid_argument" });
  assert.throws(() => ui.icon("sparkles", { bogus: true }), { code: "invalid_argument" });
});

// ---- marasi.ui.create_split ----

test("create_split resizes via GPU drag preview, clamps min_a/min_b, stacks on compact, syncs store, and destroys cleanly", () => {
  const env = createFakeEnv();
  const host = env.doc.createElement("div");
  env.doc.body.appendChild(host);
  const store = writable(0.4);
  const changes = [];

  const handle = env.ui.create_split(host, {
    direction: "horizontal",
    ratio: 0.5,
    min_a: 150,
    min_b: 200,
    store,
    on_change: (r) => changes.push(r),
  });

  // Initial ratio picked up from store (0.4).
  assert.equal(handle.ratio, 0.4);
  const root = host.querySelector("[data-m-split]");
  root._rect = { left: 0, top: 0, right: 1000, bottom: 500, width: 1000, height: 500 };
  const divider = host.querySelector("[data-m-split-handle]");

  // Pointer drag moves handle with translate3d preview and commits once on pointerup.
  divider.dispatchEvent({ type: "pointerdown", button: 0, clientX: 400, clientY: 100 });
  assert.equal(divider.getAttribute("data-dragging"), "true");
  assert.equal(divider.style.willChange, "transform");
  env.win.dispatchEvent({ type: "pointermove", clientX: 900, clientY: 100 });
  env.flushRaf();
  // Clamped to 1 - 200/1000 = 0.8 -> delta = (0.8 - 0.4) * 1000 = 400px.
  assert.equal(divider.style.transform, "translate3d(400px, 0, 0)");
  assert.equal(changes.length, 0, "on_change must not fire per frame during drag");

  env.win.dispatchEvent({ type: "pointerup", clientX: 900, clientY: 100 });
  assert.equal(handle.ratio, 0.8);
  assert.equal(divider.getAttribute("data-dragging"), null);
  assert.equal(divider.style.willChange, "");
  assert.equal(divider.style.transform, "");
  assert.deepEqual(changes, [0.8]);

  // Keyboard resize respects min_a clamping.
  divider.dispatchEvent({ type: "keydown", key: "Home" });
  assert.equal(handle.ratio, 0.15);

  // Compact stacks horizontally-oriented splits and hides handle.
  env.setTheme({ compact: true });
  assert.equal(root.getAttribute("data-stacked"), "true");
  assert.equal(divider.hidden, true);
  env.setTheme({ compact: false });
  assert.equal(root.getAttribute("data-stacked"), null);
  assert.equal(divider.hidden, false);

  // Programmatic set_ratio updates without firing on_change.
  const before = changes.length;
  handle.set_ratio(0.6);
  assert.equal(handle.ratio, 0.6);
  assert.equal(changes.length, before);

  handle.destroy();
  assert.equal(host.children.length, 0);
  assert.equal(env.winListenerCount("pointermove"), 0);
});

// ---- marasi.ui.create_dock ----

test("create_dock supports desktop resize/snap-collapse, search focus, and store sync", () => {
  const env = createFakeEnv();
  const host = env.doc.createElement("div");
  env.doc.body.appendChild(host);
  const searchEl = env.doc.createElement("input");
  const store = writable({ width: 300, collapsed: false });
  const events = [];

  const handle = env.ui.create_dock(host, {
    side: "left",
    label: "Rules",
    width: 320,
    max_width: 500,
    snap_width: 64,
    search_input: () => searchEl,
    store,
    on_change: (s) => events.push(s),
  });

  assert.deepEqual(handle.state, { collapsed: false, width: 300 });
  const resizer = host.querySelector("[data-m-dock-resizer]");
  const snapOverlay = host.querySelector("[data-m-dock-snap]");

  // Drag left below snap_width -> snap-collapse overlay shows, release collapses keeping previous width.
  resizer.dispatchEvent({ type: "pointerdown", button: 0, clientX: 300, clientY: 100 });
  env.win.dispatchEvent({ type: "pointermove", clientX: 40, clientY: 100 });
  env.flushRaf();
  assert.equal(snapOverlay.hidden, false);
  env.win.dispatchEvent({ type: "pointerup", clientX: 40, clientY: 100 });
  assert.deepEqual(handle.state, { collapsed: true, width: 300 });
  assert.deepEqual(events.at(-1), { collapsed: true, width: 300 });

  // Clicking strip search button expands and focuses search_input.
  const searchBtn = host.querySelector("[data-m-dock-search]");
  searchBtn.dispatchEvent({ type: "click" });
  env.flushRaf();
  assert.equal(handle.state.collapsed, false);
  assert.equal(searchEl.focused, true);

  handle.destroy();
  assert.equal(host.children.length, 0);
});

test("create_dock handles phone overlay, data-dock-pick close, on_back, and wide-touch push swipe", () => {
  // Phone (`compact: true, mobile: true`)
  const phoneEnv = createFakeEnv({ compact: true, mobile: true });
  const phoneHost = phoneEnv.doc.createElement("div");
  phoneEnv.doc.body.appendChild(phoneHost);
  const handle = phoneEnv.ui.create_dock(phoneHost, { label: "Targets" });

  // Starts collapsed on mobile.
  assert.equal(handle.state.collapsed, true);
  // Open via pull_handoff swipe (right swipe > DISTANCE 36).
  assert.equal(handle.pull_handoff.move({ axis: "x", dx: 50, velocityX: 0.3 }), true);
  const panel = phoneHost.querySelector("[data-m-dock-panel]");
  assert.match(panel.style.transform, /translate3d/);
  handle.pull_handoff.end({ axis: "x", dx: 50, velocityX: 0.3 });
  phoneEnv.advance(200);
  assert.equal(handle.state.collapsed, false);

  // Android Back closes open phone overlay dock and returns true.
  assert.equal(phoneEnv.pressBack(), true);
  assert.equal(handle.state.collapsed, true);
  // Next Back when already collapsed returns false.
  assert.equal(phoneEnv.pressBack(), false);

  // Reopen and tap a `[data-dock-pick]` item -> auto-collapses.
  handle.expand();
  const row = phoneEnv.doc.createElement("button");
  row.setAttribute("data-dock-pick", "");
  handle.body.appendChild(row);
  row.dispatchEvent({ type: "click", bubbles: true });
  assert.equal(handle.state.collapsed, true);
  handle.destroy();

  // Wide touch (`mobile: true, compact: false`) uses pushStyles (`margin-left`, `clip-path`).
  const tabletEnv = createFakeEnv({ compact: false, mobile: true });
  const tabletHost = tabletEnv.doc.createElement("div");
  tabletEnv.doc.body.appendChild(tabletHost);
  const tabletDock = tabletEnv.ui.create_dock(tabletHost, { label: "Sitemap", side: "left", width: 320 });
  assert.equal(tabletDock.state.collapsed, true);
  assert.equal(tabletDock.pull_handoff.move({ axis: "x", dx: 120, velocityX: 0.25 }), true);
  const tPanel = tabletHost.querySelector("[data-m-dock-panel]");
  assert.match(tPanel.style.cssText, /margin-left:/);
  assert.match(tPanel.style.cssText, /clip-path:/);
  tabletDock.pull_handoff.end({ axis: "x", dx: 120, velocityX: 0.25 });
  tabletEnv.advance(200);
  assert.equal(tabletDock.state.collapsed, false);
  tabletDock.destroy();
});

// ---- marasi.ui.create_pager ----

test("create_pager handles swipes, dock handoff, nested pager handoff, editorSelectionHeld guard, set_panes, and destroy", () => {
  const env = createFakeEnv({ compact: true, mobile: true });
  const host = env.doc.createElement("div");
  env.doc.body.appendChild(host);

  const dockHandle = env.ui.create_dock(host, { label: "Menu", side: "left" });
  const outerChanges = [];
  const outer = env.ui.create_pager(dockHandle.main, {
    panes: [
      { id: "details", label: "Details", badge: "2" },
      { id: "code", label: "Code" },
    ],
    pull_left: dockHandle.pull_handoff,
    on_change: (id, idx) => outerChanges.push([id, idx]),
  });

  // Nested inner pager inside `details`.
  const innerChanges = [];
  const inner = env.ui.create_pager(outer.pane("details"), {
    panes: [
      { id: "req", label: "Request" },
      { id: "res", label: "Response" },
    ],
    on_change: (id, idx) => innerChanges.push([id, idx]),
  });

  const innerStage = outer.pane("details").querySelector("[data-m-pager-stage]");
  const outerStage = dockHandle.main.querySelector("[data-m-pager-stage]");
  const innerChild = env.doc.createElement("div");
  inner.pane("req").appendChild(innerChild);

  const swipe = (target, fromX, toX) => {
    target.dispatchEvent({ type: "touchstart", bubbles: true, touches: [{ clientX: fromX, clientY: 100 }] });
    env.advance(16);
    target.dispatchEvent({ type: "touchmove", bubbles: true, cancelable: true, touches: [{ clientX: (fromX + toX) / 2, clientY: 100 }] });
    env.flushRaf();
    env.advance(16);
    target.dispatchEvent({ type: "touchmove", bubbles: true, cancelable: true, touches: [{ clientX: toX, clientY: 100 }] });
    env.flushRaf();
    target.dispatchEvent({ type: "touchend", bubbles: true, touches: [] });
  };

  // 1. Editor selection held suppresses swipe completely.
  env.setEditorSelected(true);
  swipe(innerChild, 200, 100);
  assert.equal(inner.active, "req");
  assert.equal(outer.active, "details");
  env.setEditorSelected(false);

  // 2. Left swipe inside nested pager pages inner first (req -> res), leaving outer on details.
  swipe(innerChild, 200, 100);
  assert.equal(inner.active, "res");
  assert.equal(outer.active, "details");
  assert.deepEqual(innerChanges, [["res", 1]]);
  assert.deepEqual(outerChanges, []);

  // 3. Another left swipe at inner's last pane hands off to outer (details -> code).
  swipe(innerChild, 200, 100);
  assert.equal(outer.active, "code");
  assert.deepEqual(outerChanges, [["code", 1]]);

  // 4. Right swipe on outer brings back details, then right swipe from first pane hands off to dock!
  swipe(outerStage, 100, 220);
  assert.equal(outer.active, "details");
  assert.equal(dockHandle.state.collapsed, true);
  swipe(outerStage, 50, 200);
  env.advance(200);
  assert.equal(dockHandle.state.collapsed, false);

  // 5. set_panes preserves mounted pane nodes by id.
  const detailsNode = outer.pane("details");
  outer.set_panes([
    { id: "details", label: "Details (updated)" },
    { id: "extra", label: "Extra" },
  ]);
  assert.equal(outer.pane("details"), detailsNode);
  assert.ok(outer.pane("extra"));

  // 6. Clean destroy.
  inner.destroy();
  outer.destroy();
  dockHandle.destroy();
  assert.equal(host.children.length, 0);
  assert.equal(innerStage.listeners.get("touchmove")?.length ?? 0, 0);
});

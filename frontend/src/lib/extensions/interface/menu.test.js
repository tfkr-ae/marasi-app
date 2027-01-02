// Unit tests for `marasi.ui.show_menu` (desktop context menu & mobile action sheet).
import { test } from "node:test";
import assert from "node:assert/strict";
import { menu } from "./sdk/parts/menu.js";

class FakeClassList {
  #set = new Set();
  constructor(owner) {
    this.owner = owner;
  }
  add(...names) {
    for (const n of names) if (n) this.#set.add(n);
    this.owner._syncClass(this.#set);
  }
  remove(...names) {
    for (const n of names) this.#set.delete(n);
    this.owner._syncClass(this.#set);
  }
  contains(name) {
    return this.#set.has(name);
  }
  reset(str) {
    this.#set = new Set(String(str || "").split(/\s+/).filter(Boolean));
  }
  toString() {
    return [...this.#set].join(" ");
  }
}

class FakeStyle {
  #props = new Map();
  cssText = "";
  setProperty(name, value) {
    this.#props.set(name, String(value));
  }
  getPropertyValue(name) {
    return this.#props.get(name) ?? "";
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
  disabled = false;
  hidden = false;
  tabIndex = -1;
  scrollTop = 0;
  scrollHeight = 0;
  clientHeight = 0;
  isContentEditable = false;
  _text = "";
  _rect = { left: 0, top: 0, right: 180, bottom: 120, width: 180, height: 120 };
  _className = "";

  constructor(tag, doc, ns = null) {
    this.localName = tag.toLowerCase();
    this.tagName = tag.toUpperCase();
    this.namespaceURI = ns;
    this.ownerDocument = doc;
    this.classList = new FakeClassList(this);
  }

  get isConnected() {
    let el = this;
    while (el) {
      if (el === this.ownerDocument?.body) return true;
      el = el.parentElement;
    }
    return false;
  }

  get className() {
    return this._className;
  }
  set className(v) {
    this._className = String(v || "");
    this.classList.reset(this._className);
  }
  _syncClass(set) {
    this._className = [...set].join(" ");
  }

  get textContent() {
    if (this.children.length === 0) return this._text;
    return this._text + this.children.map((c) => c.textContent).join("");
  }
  set textContent(v) {
    this.children = [];
    this._text = String(v ?? "");
  }

  get firstChild() {
    return this.children[0] ?? null;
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
    if (this.parentElement) this.parentElement.removeChild(this);
  }

  contains(other) {
    let cur = other;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentElement;
    }
    return false;
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
    if (name.startsWith("data-")) {
      const camel = name.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      this.dataset[camel] = String(value);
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
  }

  getBoundingClientRect() {
    return { ...this._rect };
  }

  focus() {
    if (this.ownerDocument) this.ownerDocument.activeElement = this;
  }

  scrollIntoView() {}

  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
  }
  removeEventListener(type, fn) {
    this.listeners.get(type)?.delete(fn);
  }
  dispatch(type, event = {}) {
    const ev = {
      type,
      target: this,
      defaultPrevented: false,
      stopped: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
      stopPropagation() {
        this.stopped = true;
      },
      ...event,
    };
    for (const fn of [...(this.listeners.get(type) ?? [])]) fn(ev);
    return ev;
  }

  queryAll(predicate) {
    const out = [];
    const walk = (node) => {
      for (const child of node.children) {
        if (predicate(child)) out.push(child);
        walk(child);
      }
    };
    walk(this);
    return out;
  }

  queryOne(predicate) {
    return this.queryAll(predicate)[0] ?? null;
  }
}

function createFakeEnv({ compact = false, width = 1000, height = 700, iconFn = null } = {}) {
  const listeners = new Map();
  const backHandlers = [];
  const rafQueue = [];

  const doc = {
    activeElement: null,
    documentElement: null,
    body: null,
    createElement(tag) {
      return new FakeElement(tag, doc);
    },
    createElementNS(ns, tag) {
      return new FakeElement(tag, doc, ns);
    },
  };
  doc.documentElement = new FakeElement("html", doc);
  doc.body = new FakeElement("body", doc);
  doc.documentElement.appendChild(doc.body);
  doc.activeElement = doc.body;

  const theme = { mode: "light", text_scale: 1, highlights: {}, compact };

  const win = {
    document: doc,
    HTMLElement: FakeElement,
    innerWidth: width,
    innerHeight: height,
    requestAnimationFrame(fn) {
      rafQueue.push(fn);
      return rafQueue.length;
    },
    cancelAnimationFrame(id) {
      rafQueue[id - 1] = null;
    },
    setTimeout,
    clearTimeout,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    emit(type, event = {}) {
      const ev = {
        type,
        defaultPrevented: false,
        stopped: false,
        preventDefault() {
          this.defaultPrevented = true;
        },
        stopPropagation() {
          this.stopped = true;
        },
        ...event,
      };
      for (const fn of [...(listeners.get(type) ?? [])]) fn(ev);
      return ev;
    },
    flushRaf() {
      while (rafQueue.length) {
        const fn = rafQueue.shift();
        if (fn) fn();
      }
    },
    listeners,
    backHandlers,
    triggerBack() {
      for (const fn of [...backHandlers].reverse()) {
        if (fn() === true) return true;
      }
      return false;
    },
    marasi: {
      ui: {
        get theme() {
          return theme;
        },
        on_back(fn) {
          backHandlers.push(fn);
          return () => {
            const idx = backHandlers.indexOf(fn);
            if (idx >= 0) backHandlers.splice(idx, 1);
          };
        },
        ...(iconFn ? { icon: iconFn } : {}),
      },
    },
  };

  const { ui } = menu(null, win, { theme });
  return { win, doc, show_menu: ui.show_menu, setCompact: (v) => (theme.compact = v) };
}

test("show_menu desktop clamps coordinates to viewport, supports keyboard nav, and restores focus", async () => {
  const { win, doc, show_menu } = createFakeEnv({ compact: false, width: 400, height: 300 });
  const trigger = doc.createElement("button");
  trigger.tabIndex = 0;
  doc.body.appendChild(trigger);
  trigger.focus();

  const promise = show_menu(
    [
      { id: "first", label: "First", shortcut: "⌘1", icon: "copy" },
      { id: "disabled", label: "Disabled", disabled: true },
      { divider: true, label: "Danger" },
      { id: "delete", label: "Delete", tone: "danger", icon: "trash" },
    ],
    { x: 390, y: 290 },
  );

  const menuEl = doc.body.queryOne((el) => el.hasAttribute("data-m-menu"));
  assert.ok(menuEl, "desktop menu mounted");
  // Clamped inside 400x300 viewport (menu rect defaults to 180x120 -> left = 390-180=210, top = 290-120=170).
  assert.equal(menuEl.style.left, "210px");
  assert.equal(menuEl.style.top, "170px");

  // Built-in icon SVG created via createElementNS.
  const svgs = menuEl.queryAll((el) => el.localName === "svg");
  assert.equal(svgs.length, 2);

  // ArrowDown lands on first enabled item; second ArrowDown skips disabled and lands on delete.
  win.emit("keydown", { key: "ArrowDown" });
  assert.equal(doc.activeElement.getAttribute("data-menu-id"), "first");

  win.emit("keydown", { key: "ArrowDown" });
  assert.equal(doc.activeElement.getAttribute("data-menu-id"), "delete");

  // Home returns to first; End jumps to last enabled; ArrowUp wraps cleanly.
  win.emit("keydown", { key: "Home" });
  assert.equal(doc.activeElement.getAttribute("data-menu-id"), "first");
  win.emit("keydown", { key: "End" });
  assert.equal(doc.activeElement.getAttribute("data-menu-id"), "delete");
  win.emit("keydown", { key: "ArrowDown" });
  assert.equal(doc.activeElement.getAttribute("data-menu-id"), "first");

  // Enter activates the focused item, removes menu, and restores focus to trigger.
  win.emit("keydown", { key: "Enter" });
  assert.equal(await promise, "first");
  assert.equal(doc.body.queryOne((el) => el.hasAttribute("data-m-menu")), null);
  assert.equal(doc.activeElement, trigger);
  assert.equal(win.listeners.get("keydown")?.size ?? 0, 0);
  assert.equal(win.listeners.get("pointerdown")?.size ?? 0, 0);
});

test("show_menu desktop anchor placement flips above near bottom and Escape / outside click dismiss", async () => {
  const { win, doc, show_menu } = createFakeEnv({ compact: false, width: 500, height: 300 });
  const anchor = doc.createElement("button");
  anchor._rect = { left: 420, top: 260, right: 490, bottom: 290, width: 70, height: 30 };
  doc.body.appendChild(anchor);
  anchor.focus();

  const p1 = show_menu([{ id: "a", label: "Alpha" }], { anchor });
  const m1 = doc.body.queryOne((el) => el.hasAttribute("data-m-menu"));
  // Flips above anchor (top = 260 - 2 - 120 = 138) and aligns right edge (490 - 180 = 310).
  assert.equal(m1.style.top, "138px");
  assert.equal(m1.style.left, "310px");

  // Escape dismisses with null and restores focus to anchor.
  win.emit("keydown", { key: "Escape" });
  assert.equal(await p1, null);
  assert.equal(doc.activeElement, anchor);

  // Outside click on a non-focusable element dismisses with null.
  const p2 = show_menu([{ id: "a", label: "Alpha" }], { anchor });
  const outside = doc.createElement("div");
  doc.body.appendChild(outside);
  win.emit("pointerdown", { target: outside });
  assert.equal(await p2, null);
  assert.equal(doc.activeElement, anchor);

  // Outside click on an input does NOT steal focus back to anchor.
  const input = doc.createElement("input");
  doc.body.appendChild(input);
  const p3 = show_menu([{ id: "a", label: "Alpha" }], { anchor });
  input.focus();
  win.emit("pointerdown", { target: input });
  assert.equal(await p3, null);
  assert.equal(doc.activeElement, input);
});

test("show_menu enforces single active menu invariant without leaking listeners or back handlers", async () => {
  const { win, doc, show_menu } = createFakeEnv({ compact: false });

  const first = show_menu([{ id: "one", label: "One" }], { x: 20, y: 20 });
  assert.equal(doc.body.queryAll((el) => el.hasAttribute("data-m-menu")).length, 1);
  assert.equal(win.backHandlers.length, 1);

  const second = show_menu([{ id: "two", label: "Two" }], { x: 40, y: 40 });
  assert.equal(await first, null, "previous menu resolves with null");
  assert.equal(doc.body.queryAll((el) => el.hasAttribute("data-m-menu")).length, 1);
  assert.equal(win.backHandlers.length, 1);

  const btn = doc.body.queryOne((el) => el.getAttribute("data-menu-id") === "two");
  btn.dispatch("click");
  assert.equal(await second, "two");
  assert.equal(win.backHandlers.length, 0);
});

test("show_menu on phone (compact) renders bottom action sheet, description sublines, swipe-down, backdrop tap, and Android Back", async () => {
  const { win, doc, show_menu } = createFakeEnv({ compact: true, width: 390, height: 844 });

  // 1. Renders sheet with title, subtitle, description, and dismisses via Android Back.
  const p1 = show_menu(
    [
      { id: "retest", label: "Retest", icon: "play", description: "Replay with cookie" },
      { id: "pin", label: "Pinned", checked: true },
      { divider: true, label: "Destructive" },
      { id: "del", label: "Delete", tone: "danger" },
    ],
    { title: "GET /admin", subtitle: "api.example.com" },
  );
  win.flushRaf();

  const sheet = doc.body.queryOne((el) => el.hasAttribute("data-m-sheet"));
  const scrim = doc.body.queryOne((el) => el.hasAttribute("data-m-sheet-scrim"));
  assert.ok(sheet, "bottom sheet rendered");
  assert.equal(sheet.dataset.open, "true");
  assert.equal(scrim.dataset.open, "true");
  assert.equal(sheet.queryOne((el) => el.hasAttribute("data-m-sheet-title")).textContent, "GET /admin");
  assert.equal(sheet.queryOne((el) => el.hasAttribute("data-m-sheet-subtitle")).textContent, "api.example.com");
  assert.equal(sheet.queryOne((el) => el.hasAttribute("data-m-sheet-desc")).textContent, "Replay with cookie");

  assert.equal(win.backHandlers.length, 1);
  assert.equal(win.triggerBack(), true);
  assert.equal(await p1, null);
  assert.equal(win.backHandlers.length, 0);

  // 2. Backdrop tap dismisses sheet.
  const p2 = show_menu([{ id: "x", label: "X" }]);
  const scrim2 = doc.body.queryOne((el) => el.hasAttribute("data-m-sheet-scrim"));
  scrim2.dispatch("click");
  assert.equal(await p2, null);

  // 3. Swipe down springs back when short and dismisses when past threshold.
  const p3 = show_menu([{ id: "x", label: "X" }]);
  const sheet3 = doc.body.queryOne((el) => el.hasAttribute("data-m-sheet"));
  sheet3.dispatch("touchstart", { touches: [{ clientX: 100, clientY: 10 }], timeStamp: 100 });
  sheet3.dispatch("touchmove", { touches: [{ clientX: 100, clientY: 35 }], timeStamp: 200 });
  win.flushRaf();
  assert.equal(sheet3.style.transform, "translate3d(0, 25px, 0)");
  sheet3.dispatch("touchend", { timeStamp: 250 });
  // Still open (spring back).
  assert.ok(doc.body.queryOne((el) => el.hasAttribute("data-m-sheet")));
  assert.equal(sheet3.style.transform, "");

  // Swipe past CLOSE_PX (110 px) dismisses.
  sheet3.dispatch("touchstart", { touches: [{ clientX: 100, clientY: 10 }], timeStamp: 300 });
  sheet3.dispatch("touchmove", { touches: [{ clientX: 100, clientY: 160 }], timeStamp: 380 });
  sheet3.dispatch("touchend", { timeStamp: 390 });
  assert.equal(await p3, null);
});

test("show_menu renders all text safely via textContent and delegates icons to marasi.ui.icon when present", async () => {
  const iconCalls = [];
  const { doc, show_menu } = createFakeEnv({
    compact: true,
    iconFn: (name, opts) => {
      iconCalls.push([name, opts.size]);
      const el = doc.createElement("span");
      el.setAttribute("data-custom-icon", name);
      return el;
    },
  });

  const xss = '<img src=x onerror="alert(1)">';
  const p = show_menu(
    [
      { id: "run", label: xss, icon: "sparkle-custom", description: xss },
      { divider: true, label: xss },
    ],
    { title: xss, subtitle: xss },
  );

  const sheet = doc.body.queryOne((el) => el.hasAttribute("data-m-sheet"));
  assert.equal(sheet.queryAll((el) => el.localName === "img").length, 0);
  assert.equal(sheet.queryOne((el) => el.hasAttribute("data-m-sheet-title")).textContent, xss);
  assert.equal(sheet.queryOne((el) => el.hasAttribute("data-m-sheet-subtitle")).textContent, xss);
  assert.equal(sheet.queryOne((el) => el.hasAttribute("data-m-sheet-label")).textContent, xss);
  assert.equal(sheet.queryOne((el) => el.hasAttribute("data-m-sheet-desc")).textContent, xss);
  assert.equal(sheet.queryOne((el) => el.hasAttribute("data-m-sheet-group")).textContent, xss);
  assert.deepEqual(iconCalls, [["sparkle-custom", 16]]);

  sheet.queryOne((el) => el.getAttribute("data-menu-id") === "run").dispatch("click");
  assert.equal(await p, "run");
});

test("show_menu validates options and items and rejects with invalid_argument", async () => {
  const { show_menu } = createFakeEnv();
  await assert.rejects(show_menu("not-array", { bogus: 1 }), (err) => err.code === "invalid_argument" && /unknown field bogus/.test(err.message));
  await assert.rejects(show_menu("not-array"), (err) => err.code === "invalid_argument");
  await assert.rejects(show_menu([{ id: "", label: "Bad" }]), (err) => err.code === "invalid_argument");
  await assert.rejects(show_menu([{ id: "a", label: "A", tone: "loud" }]), (err) => err.code === "invalid_argument");
  assert.equal(await show_menu([]), null);
});

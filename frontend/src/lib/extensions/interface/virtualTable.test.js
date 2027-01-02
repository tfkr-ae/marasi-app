// Unit tests for `marasi.ui.create_virtual_table`, including DOM pooling,
// 50,000-row CPU budget, live append/prepend/update, sorting, column resizing,
// keyboard & multi-select navigation, and desktop/mobile context menu triggers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { writable } from "svelte/store";
import { cpuMs, timed } from "../../testTime.js";
import { virtualTable } from "./sdk/parts/virtualTable.js";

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
  hidden = false;
  tabIndex = -1;
  scrollTop = 0;
  clientHeight = 0;
  offsetHeight = 0;
  isContentEditable = false;
  _text = "";
  _className = "";
  _rect = { left: 0, top: 0, right: 800, bottom: 400, width: 800, height: 400 };

  constructor(tag, doc) {
    this.localName = tag.toLowerCase();
    this.tagName = tag.toUpperCase();
    this.ownerDocument = doc;
    this.classList = new FakeClassList(this);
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

  matches(selector) {
    if (selector === "tr[data-m-vtable-row]") return this.localName === "tr" && this.hasAttribute("data-m-vtable-row");
    if (selector === "[data-m-vtable-resizer]") return this.hasAttribute("data-m-vtable-resizer");
    if (selector === "[data-m-vtable-sort-mark]") return this.hasAttribute("data-m-vtable-sort-mark");
    if (selector === "[data-m-vtable-resizer], [data-m-vtable-sort-btn]") {
      return this.hasAttribute("data-m-vtable-resizer") || this.hasAttribute("data-m-vtable-sort-btn");
    }
    if (selector === ".cm-editor") return this.classList.contains("cm-editor");
    return false;
  }

  closest(selector) {
    let cur = this;
    while (cur) {
      if (cur.matches(selector)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  querySelector(selector) {
    for (const child of this.children) {
      if (child.matches(selector)) return child;
      const found = child.querySelector(selector);
      if (found) return found;
    }
    return null;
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

  getBoundingClientRect() {
    return { ...this._rect };
  }

  focus() {
    if (this.ownerDocument) this.ownerDocument.activeElement = this;
  }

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
    for (let cur = this; cur && !ev.stopped; cur = cur.parentElement) {
      for (const fn of [...(cur.listeners.get(type) ?? [])]) fn(ev);
    }
    return ev;
  }
}

function createFakeDom({ compact = false, viewportHeight = 284 } = {}) {
  const listeners = new Map();
  const rafQueue = [];
  const resizeObservers = [];
  const themeListeners = new Set();
  let theme = { mode: "light", text_scale: 1, highlights: {}, compact };

  const doc = {
    activeElement: null,
    body: null,
    createElement(tag) {
      const el = new FakeElement(tag, doc);
      if (tag === "thead") el.offsetHeight = 24;
      if (tag === "div") el.clientHeight = viewportHeight;
      return el;
    },
  };
  doc.body = new FakeElement("body", doc);
  const container = new FakeElement("div", doc);
  container.clientHeight = viewportHeight;
  doc.body.appendChild(container);

  class FakeResizeObserver {
    constructor(cb) {
      this.cb = cb;
      this.observed = new Set();
      this.disconnected = false;
      resizeObservers.push(this);
    }
    observe(el) {
      this.observed.add(el);
    }
    disconnect() {
      this.disconnected = true;
      this.observed.clear();
    }
    fire(height) {
      if (!this.disconnected) this.cb([{ contentRect: { height } }]);
    }
  }

  const win = {
    document: doc,
    ResizeObserver: FakeResizeObserver,
    requestAnimationFrame(fn) {
      rafQueue.push(fn);
      return rafQueue.length;
    },
    cancelAnimationFrame(id) {
      rafQueue[id - 1] = null;
    },
    setTimeout: (...args) => setTimeout(...args),
    clearTimeout: (...args) => clearTimeout(...args),
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    emit(type, event = {}) {
      for (const fn of [...(listeners.get(type) ?? [])]) fn(event);
    },
    flushRaf() {
      while (rafQueue.length) {
        const fn = rafQueue.shift();
        if (fn) fn();
      }
    },
    setTheme(next) {
      theme = { ...theme, ...next };
      for (const cb of [...themeListeners]) cb(theme);
    },
    resizeObservers,
    marasi: {
      ui: {
        get theme() {
          return theme;
        },
        on_theme(cb) {
          themeListeners.add(cb);
          return () => themeListeners.delete(cb);
        },
      },
    },
  };

  const { ui } = virtualTable(null, win, { theme });
  return { win, doc, container, create_virtual_table: ui.create_virtual_table };
}

function makeRows(count, offset = 0) {
  const rows = new Array(count);
  for (let i = 0; i < count; i++) {
    const id = offset + i + 1;
    rows[i] = { id: `r-${id}`, num: id, path: `/api/v1/item/${id}`, highlight: id % 5 === 0 ? 3 : null };
  }
  return rows;
}

test("create_virtual_table pools DOM nodes for 50,000 rows within strict CPU budget and skips unchanged slots on incremental scroll", () => {
  const { win, container, create_virtual_table } = createFakeDom({ viewportHeight: 284 }); // 284 - 24 header = 260px => 10 visible rows at 26px
  let renderCalls = 0;

  const handle = create_virtual_table(container, {
    columns: [
      { id: "num", label: "#", width: 60, align: "right", render: (cell, row) => { renderCalls++; cell.textContent = String(row.num); } },
      { id: "path", label: "Path", width: "fill", render: (cell, row) => { cell.textContent = row.path; } },
    ],
    row_key: (r) => r.id,
    overscan: 8,
    row_highlight: (r) => r.highlight,
    row_class: (r) => (r.num === 1 ? "first-row" : null),
  });

  const rows50k = makeRows(50_000);
  const elapsed = cpuMs(() => {
    handle.set_rows(rows50k);
    const root = container.children[0];
    // Simulate 100 scroll positions across the full 50,000-row table.
    for (let step = 1; step <= 100; step++) {
      root.scrollTop = step * 12_000;
      root.dispatch("scroll");
      win.flushRaf();
    }
  });

  const root = container.children[0];
  const table = root.queryAll((el) => el.localName === "table")[0];
  const tbody = root.queryAll((el) => el.localName === "tbody")[0];

  assert.equal(table.getAttribute("role"), "grid");
  assert.equal(table.getAttribute("aria-rowcount"), "50000");
  assert.equal(tbody.style.height, `${50_000 * 26}px`);

  // Pool size = ceil(260/26) + 2*8 + 1 = 27 TR nodes — NEVER 50,000!
  assert.equal(tbody.children.length, 27);
  // Well within js-test-budget.mjs (1500 ms).
  assert.ok(elapsed < 400, `50k rows + 100 scroll ticks took ${elapsed.toFixed(1)} ms CPU`);

  // Verify modulo slot stability: scrolling down by 1 row re-renders ONLY the 1 newly entering row.
  root.scrollTop = 26 * 20; // row 20 at top
  root.dispatch("scroll");
  win.flushRaf();
  renderCalls = 0;

  root.scrollTop = 26 * 21; // advance by 1 row
  root.dispatch("scroll");
  win.flushRaf();
  assert.equal(renderCalls, 1, "advancing scroll by 1 row should render only 1 newly entering row");

  // Verify translate3d positioning and highlight / custom row class cleanup on recycling.
  const visibleRows = tbody.children.filter((tr) => !tr.hidden);
  const row25 = visibleRows.find((tr) => tr.dataset.rowIndex === "24"); // num 25 -> highlight 3
  assert.ok(row25);
  assert.equal(row25.style.transform, `translate3d(0, ${24 * 26}px, 0)`);
  assert.equal(row25.getAttribute("aria-rowindex"), "25");
  assert.equal(row25.className, "m-highlight-3");
  assert.ok(!row25.className.includes("first-row"));

  handle.destroy();
  assert.equal(container.children.length, 0);
  assert.equal(win.resizeObservers[0].disconnected, true);
});

test("create_virtual_table supports live append_rows, prepend_rows with preserve_scroll, update_row, and empty state", () => {
  const { container, create_virtual_table } = createFakeDom({ viewportHeight: 284 });
  const handle = create_virtual_table(container, {
    columns: [{ id: "path", label: "Path", width: "fill", render: (cell, row) => { cell.textContent = row.path; } }],
    row_key: (r) => r.id,
    empty_text: "No traffic captured",
  });

  const root = container.children[0];
  const emptyEl = root.queryAll((el) => el.hasAttribute("data-m-vtable-empty"))[0];
  const tbody = root.queryAll((el) => el.localName === "tbody")[0];
  assert.equal(emptyEl.hidden, false);
  assert.equal(emptyEl.textContent, "No traffic captured");

  // Set 50 rows -> hides empty state.
  handle.set_rows(makeRows(50));
  assert.equal(emptyEl.hidden, true);

  // Prepend while at top (scrollTop === 0): stays at 0 so newest rows appear immediately.
  handle.prepend_rows([{ id: "new-1", num: 0, path: "/newest" }], { preserve_scroll: true });
  assert.equal(root.scrollTop, 0);
  const firstVisible = tbody.children.find((tr) => tr.dataset.rowIndex === "0");
  assert.equal(firstVisible.dataset.rowKey, "new-1");
  assert.equal(firstVisible.children[0].textContent, "/newest");

  // Scroll down, then prepend 5 rows with preserve_scroll: true -> scrollTop increases by 5 * 26 = 130.
  root.scrollTop = 260;
  handle.prepend_rows(makeRows(5, 1000), { preserve_scroll: true });
  assert.equal(root.scrollTop, 260 + 5 * 26);

  // Prepend with preserve_scroll: false leaves scrollTop untouched.
  handle.prepend_rows(makeRows(2, 2000), { preserve_scroll: false });
  assert.equal(root.scrollTop, 260 + 5 * 26);

  // Append with stick_to_bottom: true when NOT at bottom -> does not jump.
  handle.append_rows([{ id: "tail-1", num: 99, path: "/tail-1" }], { stick_to_bottom: true });
  assert.equal(root.scrollTop, 260 + 5 * 26);

  // Scroll to bottom, then append with stick_to_bottom: true -> stays pinned to bottom.
  handle.scroll_to_index(58, "start");
  const bottomBefore = root.scrollTop;
  handle.append_rows([{ id: "tail-2", num: 100, path: "/tail-2" }], { stick_to_bottom: true });
  assert.equal(root.scrollTop, bottomBefore + 26);

  // update_row updates a visible row in place immediately.
  handle.update_row("tail-2", { id: "tail-2", num: 100, path: "/tail-2-updated" });
  const tailRow = tbody.children.find((tr) => tr.dataset.rowKey === "tail-2");
  assert.ok(tailRow);
  assert.equal(tailRow.children[0].textContent, "/tail-2-updated");

  // Clearing rows brings empty state back.
  handle.set_rows([]);
  assert.equal(emptyEl.hidden, false);
  handle.destroy();
});

test("create_virtual_table supports sorting, resizable columns with column_store persistence, and set_columns", () => {
  const { win, container, create_virtual_table } = createFakeDom();
  const colStore = writable({ num: 88 });
  const sorts = [];

  const handle = create_virtual_table(container, {
    columns: [
      { id: "num", label: "#", width: 60, min_width: 40, max_width: 200, align: "right", resizable: true, sortable: true, render: (c, r) => (c.textContent = String(r.num)) },
      { id: "path", label: "Path", width: "fill", min_width: 100, sortable: true, render: (c, r) => (c.textContent = r.path) },
    ],
    row_key: (r) => r.id,
    column_store: colStore,
    on_sort: (id, dir) => sorts.push([id, dir]),
  });

  handle.set_rows(makeRows(10));
  const root = container.children[0];
  const table = root.queryAll((el) => el.localName === "table")[0];
  // Initial width hydrated from column_store (88px instead of 60px).
  assert.equal(table.style.getPropertyValue("--vt-cols"), "88px minmax(100px, 1fr)");

  // Clicking sortable header toggles asc -> desc and updates aria-sort.
  const thNum = root.queryAll((el) => el.localName === "th")[0];
  thNum._rect.width = 88;
  thNum.dispatch("click");
  assert.deepEqual(sorts, [["num", "asc"]]);
  assert.equal(thNum.getAttribute("aria-sort"), "ascending");
  thNum.dispatch("click");
  assert.deepEqual(sorts, [["num", "asc"], ["num", "desc"]]);
  assert.equal(thNum.getAttribute("aria-sort"), "descending");

  // Dragging column resizer updates --vt-cols via rAF and persists to column_store on pointerup.
  const resizer = thNum.querySelector("[data-m-vtable-resizer]");
  let stored;
  const unsub = colStore.subscribe((v) => (stored = v));
  resizer.dispatch("pointerdown", { clientX: 100, clientY: 10 });
  win.emit("pointermove", { clientX: 142, clientY: 10 });
  win.flushRaf();
  assert.equal(table.style.getPropertyValue("--vt-cols"), "130px minmax(100px, 1fr)");
  win.emit("pointerup", { clientX: 150, clientY: 10 });
  assert.equal(stored.num, 138);
  // Click right after drag is suppressed so sorting doesn't fire accidentally.
  thNum.dispatch("click");
  assert.equal(sorts.length, 2);
  // Keyboard resizing on the column separator updates width and persists to column_store.
  thNum._rect.width = 138;
  resizer.dispatch("keydown", { key: "ArrowRight" });
  assert.equal(stored.num, 150);
  unsub();

  // set_columns rebuilds headers and recycled TD cells cleanly.
  handle.set_columns([{ id: "only", label: "Only", width: "fill", render: (c, r) => (c.textContent = r.id) }]);
  assert.equal(root.queryAll((el) => el.localName === "th").length, 1);
  const firstRow = root.queryAll((el) => el.hasAttribute("data-m-vtable-row") && !el.hidden)[0];
  assert.equal(firstRow.children.length, 1);
  assert.equal(firstRow.children[0].textContent, "r-1");

  handle.destroy();
});

test("create_virtual_table handles keyboard navigation, multi-select, activation, and never steals keys from focused inputs", () => {
  const { doc, container, create_virtual_table } = createFakeDom({ viewportHeight: 284 });
  const selections = [];
  const activations = [];

  const handle = create_virtual_table(container, {
    columns: [{ id: "path", label: "Path", width: "fill", render: (c, r) => (c.textContent = r.path) }],
    row_key: (r) => r.id,
    selection: "multiple",
    on_select: (keys, focused) => selections.push({ keys, focused: focused?.id ?? null }),
    on_activate: (row, idx) => activations.push([row.id, idx]),
  });

  handle.set_rows(makeRows(100));
  const root = container.children[0];
  const tbody = root.queryAll((el) => el.localName === "tbody")[0];
  const rowEl = (index) => tbody.children.find((tr) => tr.dataset.rowIndex === String(index));

  // Click row 1, Shift+Click row 3 -> range [r-2, r-3, r-4].
  rowEl(1).dispatch("click");
  assert.deepEqual(handle.get_selection(), ["r-2"]);
  rowEl(3).dispatch("click", { shiftKey: true });
  assert.deepEqual(handle.get_selection(), ["r-2", "r-3", "r-4"]);

  // Cmd/Ctrl+Click toggles individual rows.
  rowEl(2).dispatch("click", { metaKey: true });
  assert.deepEqual(handle.get_selection(), ["r-2", "r-4"]);
  rowEl(0).dispatch("click", { ctrlKey: true });
  assert.deepEqual(handle.get_selection(), ["r-1", "r-2", "r-4"]);

  // Keyboard navigation: j / ArrowDown / k / ArrowUp / PageDown / End / Home / Enter.
  root.dispatch("keydown", { key: "j" });
  assert.deepEqual(handle.get_selection(), ["r-2"]);
  root.dispatch("keydown", { key: "PageDown" });
  assert.deepEqual(handle.get_selection(), ["r-11"]);
  root.dispatch("keydown", { key: "End" });
  assert.deepEqual(handle.get_selection(), ["r-100"]);
  root.dispatch("keydown", { key: "Home" });
  assert.deepEqual(handle.get_selection(), ["r-1"]);
  root.dispatch("keydown", { key: "Enter" });
  assert.deepEqual(activations, [["r-1", 0]]);

  // Focused input inside or targeting keydown must NOT be intercepted.
  const input = doc.createElement("input");
  root.appendChild(input);
  const inputEv = input.dispatch("keydown", { key: "j" });
  assert.equal(inputEv.defaultPrevented, false);
  assert.deepEqual(handle.get_selection(), ["r-1"]);

  // Programmatic set_selection + scroll_to_key.
  handle.set_selection(["r-50", "r-52"], { scroll: true });
  assert.deepEqual(handle.get_selection(), ["r-50", "r-52"]);
  assert.ok(root.scrollTop > 0);

  handle.destroy();
});

timed("create_virtual_table triggers on_row_context on right-click and mobile long-press (cancelling on >8px move)", async () => {
  const { win, container, create_virtual_table } = createFakeDom({ compact: true });
  const contexts = [];

  const handle = create_virtual_table(container, {
    columns: [{ id: "path", label: "Path", width: "fill", render: (c, r) => (c.textContent = r.path) }],
    row_key: (r) => r.id,
    on_row_context: (row, ev) => contexts.push({ id: row.id, x: ev.x, y: ev.y, tag: ev.anchor.localName }),
  });
  handle.set_rows(makeRows(20));

  const root = container.children[0];
  const tbody = root.queryAll((el) => el.localName === "tbody")[0];
  const row0 = tbody.children.find((tr) => tr.dataset.rowIndex === "0");
  const row1 = tbody.children.find((tr) => tr.dataset.rowIndex === "1");

  // Default row height in compact mode is 32px; switching theme to desktop updates to 26px.
  assert.equal(row0.style.height, "32px");

  // Desktop right-click triggers on_row_context and selects the row.
  const ctxEv = row0.dispatch("contextmenu", { clientX: 120, clientY: 80 });
  assert.equal(ctxEv.defaultPrevented, true);
  assert.deepEqual(contexts, [{ id: "r-1", x: 120, y: 80, tag: "tr" }]);
  assert.deepEqual(handle.get_selection(), ["r-1"]);

  // Mobile long-press cancelled when finger moves > 8px (scrolling never opens accidental menu).
  row1.dispatch("touchstart", { touches: [{ clientX: 100, clientY: 100 }] });
  row1.dispatch("touchmove", { touches: [{ clientX: 100, clientY: 112 }] });
  await new Promise((r) => setTimeout(r, 600));
  assert.equal(contexts.length, 1);

  // Mobile long-press held steady fires after 500ms and suppresses follow-up synthetic click.
  row1.dispatch("touchstart", { touches: [{ clientX: 100, clientY: 100 }] });
  await new Promise((r) => setTimeout(r, 550));
  assert.equal(contexts.length, 2);
  assert.deepEqual(contexts[1], { id: "r-2", x: 100, y: 100, tag: "tr" });
  const followClick = row1.dispatch("click");
  assert.equal(followClick.defaultPrevented, true);

  // Theme change updates default row height from 32px to 26px.
  win.setTheme({ compact: false });
  assert.equal(tbody.style.height, `${20 * 26}px`);

  handle.destroy();
});

// Virtualized `.m-table`: `marasi.ui.create_virtual_table(container, config)`.
// Zero external dependencies. Allocates a fixed pool of `<tr>` nodes sized to
// `ceil(viewportHeight / rowHeight) + 2 * overscan` and recycles them via
// `translate3d(0, offsetY, 0)` on rAF-coalesced scroll ticks. Uses a two-array
// deque + monotonic position map so `append_rows`, `prepend_rows`, and
// `update_row` are O(1) per row even with 50,000+ rows.
import { isEditable } from "../../../../keybindings/gate.js";
import { startResizeDrag } from "../../../../resizeDrag.js";

const DEFAULT_DESKTOP_ROW_HEIGHT = 26;
const DEFAULT_TOUCH_ROW_HEIGHT = 32;
const DEFAULT_OVERSCAN = 8;
const DEFAULT_MIN_COL_WIDTH = 48;
const DEFAULT_COL_WIDTH = 120;
const LONG_PRESS_MS = 500;
const LONG_PRESS_MOVE_PX = 8;
const SELECTION_MODES = ["none", "single", "multiple"];
const ALIGNS = ["left", "right", "center"];
const SCROLL_ALIGNS = ["nearest", "center", "start"];

function sdkError(code, message) {
  return Object.assign(new Error(message), { code });
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function isTouchLayout(win, given) {
  if (win.marasi?.ui?.theme?.compact !== undefined) return Boolean(win.marasi.ui.theme.compact);
  if (given?.theme?.compact !== undefined) return Boolean(given.theme.compact);
  return Boolean(win.matchMedia?.("(pointer: coarse)")?.matches);
}

function validateColumn(col) {
  if (!col || typeof col !== "object") throw sdkError("invalid_argument", "each column must be an object");
  if (typeof col.id !== "string" || !col.id) throw sdkError("invalid_argument", "each column must have a non-empty id");
  if (typeof col.label !== "string") throw sdkError("invalid_argument", "each column must have a label");
  if (typeof col.render !== "function") throw sdkError("invalid_argument", `column "${col.id}" must have a render function`);
  if (col.width !== undefined && col.width !== "fill" && (typeof col.width !== "number" || !Number.isFinite(col.width) || col.width <= 0)) {
    throw sdkError("invalid_argument", `column "${col.id}" width must be a positive number or "fill"`);
  }
  if (col.min_width !== undefined && (typeof col.min_width !== "number" || !Number.isFinite(col.min_width) || col.min_width <= 0)) {
    throw sdkError("invalid_argument", `column "${col.id}" min_width must be a positive number`);
  }
  if (col.max_width !== undefined && (typeof col.max_width !== "number" || !Number.isFinite(col.max_width) || col.max_width <= 0)) {
    throw sdkError("invalid_argument", `column "${col.id}" max_width must be a positive number`);
  }
  if (col.align !== undefined && !ALIGNS.includes(col.align)) {
    throw sdkError("invalid_argument", `column "${col.id}" align must be ${ALIGNS.map((a) => `"${a}"`).join(", ")}`);
  }
  const minWidth = col.min_width ?? DEFAULT_MIN_COL_WIDTH;
  const maxWidth = col.max_width !== undefined ? Math.max(minWidth, col.max_width) : Infinity;
  return {
    id: col.id,
    label: col.label,
    width: col.width ?? "fill",
    min_width: minWidth,
    max_width: maxWidth,
    align: col.align ?? "left",
    resizable: Boolean(col.resizable),
    sortable: Boolean(col.sortable),
    render: col.render,
  };
}

function validateConfig(container, config) {
  if (!container || typeof container !== "object" || container.nodeType !== 1) {
    throw sdkError("invalid_argument", "container must be an HTML element");
  }
  if (!config || typeof config !== "object" || Array.isArray(config)) {
    throw sdkError("invalid_argument", "config must be an object");
  }
  if (!Array.isArray(config.columns) || config.columns.length === 0) {
    throw sdkError("invalid_argument", "columns must be a non-empty array");
  }
  if (typeof config.row_key !== "function") {
    throw sdkError("invalid_argument", "row_key must be a function");
  }
  if (config.row_height !== undefined && (typeof config.row_height !== "number" || !Number.isFinite(config.row_height) || config.row_height <= 0)) {
    throw sdkError("invalid_argument", "row_height must be a positive number");
  }
  if (config.overscan !== undefined && (!Number.isSafeInteger(config.overscan) || config.overscan < 0)) {
    throw sdkError("invalid_argument", "overscan must be a non-negative integer");
  }
  const selection = config.selection ?? "single";
  if (!SELECTION_MODES.includes(selection)) {
    throw sdkError("invalid_argument", `selection must be ${SELECTION_MODES.map((m) => `"${m}"`).join(", ")}`);
  }
  return {
    columns: config.columns.map(validateColumn),
    row_key: config.row_key,
    explicitRowHeight: config.row_height ?? null,
    overscan: config.overscan ?? DEFAULT_OVERSCAN,
    selection,
    row_highlight: typeof config.row_highlight === "function" ? config.row_highlight : null,
    row_class: typeof config.row_class === "function" ? config.row_class : null,
    column_store: config.column_store ?? null,
    empty_text: typeof config.empty_text === "string" ? config.empty_text : "",
    on_select: typeof config.on_select === "function" ? config.on_select : null,
    on_activate: typeof config.on_activate === "function" ? config.on_activate : null,
    on_sort: typeof config.on_sort === "function" ? config.on_sort : null,
    on_row_context: typeof config.on_row_context === "function" ? config.on_row_context : null,
  };
}

function cellBaseClass(col) {
  const parts = [];
  if (col.align === "right") parts.push("m-num");
  if (col.width === "fill") parts.push("m-fill");
  return parts.join(" ");
}

export function virtualTable(_link, win, given = {}) {
  return {
    ui: {
      /**
       * Mounts a high-performance virtualized `.m-table` inside `container`
       * with fixed-height DOM row pooling, sticky headers, optional resizable
       * & sortable columns, keyboard navigation, multi-select, and desktop
       * right-click / mobile long-press context menu hooks.
       */
      create_virtual_table(container, rawConfig) {
        const cfg = validateConfig(container, rawConfig);
        const doc = container.ownerDocument ?? win.document;
        if (!doc || typeof doc.createElement !== "function") {
          throw sdkError("invalid_argument", "document is not available");
        }

        const raf = typeof win.requestAnimationFrame === "function" ? (fn) => win.requestAnimationFrame(fn) : (fn) => win.setTimeout(fn, 0);
        const caf = typeof win.cancelAnimationFrame === "function" ? (id) => win.cancelAnimationFrame(id) : (id) => win.clearTimeout(id);

        let columns = cfg.columns;
        let colBaseClasses = columns.map(cellBaseClass);
        let rowHeight = cfg.explicitRowHeight ?? (isTouchLayout(win, given) ? DEFAULT_TOUCH_ROW_HEIGHT : DEFAULT_DESKTOP_ROW_HEIGHT);
        let overscan = cfg.overscan;
        let destroyed = false;

        // O(1) two-array deque: logical index `i` maps to `front[front.length - 1 - i]`
        // when `i < front.length`, else `back[i - front.length]`.
        // Monotonic position `pos`: `pos < 0` => `front[-pos - 1]`, `pos >= 0` => `back[pos]`.
        // Current logical index of any `pos` is `pos + front.length`.
        let front = [];
        let frontKeys = [];
        let back = [];
        let backKeys = [];
        const keyToPos = new Map();

        const rowCount = () => front.length + back.length;
        const indexOfKey = (key) => {
          const pos = keyToPos.get(key);
          return pos === undefined ? -1 : pos + front.length;
        };
        const rowAt = (index) => (index < front.length ? front[front.length - 1 - index] : back[index - front.length]);
        const keyAt = (index) => (index < front.length ? frontKeys[front.length - 1 - index] : backKeys[index - front.length]);
        const setRowAtPos = (pos, row) => {
          if (pos < 0) front[-pos - 1] = row;
          else back[pos] = row;
        };

        // Column widths & sort state.
        const colWidths = new Map();
        let savedStoreWidths = {};
        let sortState = null; // { column_id, direction: "asc" | "desc" }
        let suppressSortClick = false;
        let activeResizeCancel = null;

        // Selection & focus state.
        let selectedKeys = new Set();
        let focusedKey = null;
        let rangeAnchorKey = null;

        // Viewport & pooling state.
        let headerHeight = 24;
        let viewportHeight = 400;
        let rafId = 0;
        let renderEpoch = 0;
        let pool = [];
        let headerCells = [];

        // Long-press state.
        let longPressTimer = 0;
        let longPressOrigin = null;
        let suppressNextClick = false;

        // ---- Build root DOM ----
        const root = doc.createElement("div");
        root.setAttribute("data-m-vtable", "");
        root.style.position = "relative";
        root.style.height = "100%";
        root.style.overflow = "auto";
        root.style.overscrollBehavior = "contain";

        const table = doc.createElement("table");
        table.className = "m-table";
        table.setAttribute("data-m-vtable-table", "");
        table.setAttribute("role", "grid");
        table.setAttribute("aria-rowcount", "0");
        table.style.setProperty("--vt-row-h", `${rowHeight}px`);

        const thead = doc.createElement("thead");
        thead.setAttribute("data-m-vtable-head", "");
        thead.setAttribute("role", "rowgroup");
        const headRow = doc.createElement("tr");
        headRow.setAttribute("role", "row");
        thead.appendChild(headRow);

        const tbody = doc.createElement("tbody");
        tbody.setAttribute("data-m-vtable-body", "");
        tbody.setAttribute("role", "rowgroup");
        tbody.style.position = "relative";
        tbody.style.display = "block";
        tbody.style.height = "0px";

        table.appendChild(thead);
        table.appendChild(tbody);
        root.appendChild(table);

        const emptyEl = doc.createElement("div");
        emptyEl.className = "m-empty";
        emptyEl.setAttribute("data-m-vtable-empty", "");
        emptyEl.textContent = cfg.empty_text;
        emptyEl.hidden = true;
        root.appendChild(emptyEl);

        container.appendChild(root);

        // ---- Column layout & headers ----
        function applyColumnWidthsFromStore(saved) {
          if (!saved || typeof saved !== "object") return;
          savedStoreWidths = { ...saved };
          for (const col of columns) {
            const w = saved[col.id];
            if (typeof w === "number" && Number.isFinite(w) && w > 0) {
              colWidths.set(col.id, clamp(Math.round(w), col.min_width, col.max_width));
            }
          }
          syncGridTemplate();
        }

        function syncGridTemplate() {
          const tracks = [];
          let minTotal = 0;
          for (const col of columns) {
            const explicit = colWidths.get(col.id);
            if (explicit !== undefined) {
              tracks.push(`${explicit}px`);
              minTotal += explicit;
            } else if (col.width === "fill") {
              tracks.push(`minmax(${col.min_width}px, 1fr)`);
              minTotal += col.min_width;
            } else {
              const w = clamp(col.width, col.min_width, col.max_width);
              tracks.push(`${w}px`);
              minTotal += w;
            }
          }
          table.style.setProperty("--vt-cols", tracks.join(" "));
          table.style.minWidth = `${minTotal}px`;
        }

        function updateSortIndicators() {
          for (let i = 0; i < columns.length; i++) {
            const col = columns[i];
            const th = headerCells[i];
            if (!th) continue;
            const mark = th.querySelector?.("[data-m-vtable-sort-mark]");
            if (sortState && sortState.column_id === col.id) {
              th.setAttribute("aria-sort", sortState.direction === "asc" ? "ascending" : "descending");
              if (mark) mark.textContent = sortState.direction === "asc" ? "▲" : "▼";
            } else {
              th.removeAttribute("aria-sort");
              if (mark) mark.textContent = "";
            }
          }
        }

        function buildHeader() {
          while (headRow.firstChild) headRow.removeChild(headRow.firstChild);
          headerCells = [];
          for (let c = 0; c < columns.length; c++) {
            const col = columns[c];
            const th = doc.createElement("th");
            th.setAttribute("role", "columnheader");
            th.setAttribute("data-col-id", col.id);
            if (col.align === "right") th.classList.add("m-num");
            if (col.align === "center") th.dataset.align = "center";
            if (col.width === "fill") th.classList.add("m-fill");

            const content = doc.createElement("span");
            content.setAttribute("data-m-vtable-th-label", "");
            content.textContent = col.label;

            if (col.sortable) {
              th.setAttribute("data-sortable", "true");
              const sortBtn = doc.createElement("button");
              sortBtn.type = "button";
              sortBtn.setAttribute("data-m-vtable-sort-btn", "");
              sortBtn.appendChild(content);
              const mark = doc.createElement("span");
              mark.setAttribute("data-m-vtable-sort-mark", "");
              mark.setAttribute("aria-hidden", "true");
              sortBtn.appendChild(mark);
              sortBtn.addEventListener("click", (event) => {
                if (destroyed || suppressSortClick) return;
                event.stopPropagation();
                const nextDir = sortState && sortState.column_id === col.id && sortState.direction === "asc" ? "desc" : "asc";
                sortState = { column_id: col.id, direction: nextDir };
                updateSortIndicators();
                cfg.on_sort?.(col.id, nextDir);
              });
              th.appendChild(sortBtn);
            } else {
              th.appendChild(content);
            }

            if (col.resizable) {
              const handle = doc.createElement("span");
              handle.setAttribute("data-m-vtable-resizer", "");
              handle.setAttribute("role", "separator");
              handle.setAttribute("aria-orientation", "vertical");
              handle.setAttribute("aria-label", `Resize ${col.label} column`);
              handle.tabIndex = 0;
              const persistColumnWidth = (finalW) => {
                colWidths.set(col.id, finalW);
                syncGridTemplate();
                if (cfg.column_store) {
                  const nextSaved = { ...savedStoreWidths, [col.id]: finalW };
                  savedStoreWidths = nextSaved;
                  if (typeof cfg.column_store.set === "function") cfg.column_store.set(nextSaved);
                  else if (typeof cfg.column_store.update === "function") cfg.column_store.update(() => nextSaved);
                }
              };
              handle.addEventListener("keydown", (event) => {
                if (destroyed) return;
                if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                event.preventDefault();
                event.stopPropagation();
                const step = event.shiftKey ? 40 : 12;
                const currentW = Math.round(
                  th.getBoundingClientRect?.().width ||
                    colWidths.get(col.id) ||
                    (typeof col.width === "number" ? col.width : DEFAULT_COL_WIDTH),
                );
                const nextW = clamp(currentW + (event.key === "ArrowRight" ? step : -step), col.min_width, col.max_width);
                persistColumnWidth(nextW);
              });
              handle.addEventListener("pointerdown", (event) => {
                if (destroyed) return;
                event.preventDefault();
                event.stopPropagation();
                activeResizeCancel?.();
                const startWidth = Math.round(
                  th.getBoundingClientRect?.().width ||
                    colWidths.get(col.id) ||
                    (typeof col.width === "number" ? col.width : DEFAULT_COL_WIDTH),
                );
                const startX = event.clientX;
                handle.dataset.dragging = "true";
                suppressSortClick = true;
                activeResizeCancel = startResizeDrag({
                  axis: "col",
                  startX,
                  startY: event.clientY,
                  win,
                  doc,
                  raf,
                  caf,
                  onFrame: (clientX) => {
                    if (destroyed) return;
                    const nextW = clamp(Math.round(startWidth + (clientX - startX)), col.min_width, col.max_width);
                    if (colWidths.get(col.id) === nextW) return;
                    colWidths.set(col.id, nextW);
                    syncGridTemplate();
                  },
                  onEnd: (clientX) => {
                    delete handle.dataset.dragging;
                    activeResizeCancel = null;
                    const finalW = clamp(Math.round(startWidth + (clientX - startX)), col.min_width, col.max_width);
                    persistColumnWidth(finalW);
                    win.setTimeout(() => {
                      suppressSortClick = false;
                    }, 0);
                  },
                });
              });
              th.appendChild(handle);
            }

            if (col.sortable) {
              th.addEventListener("click", (event) => {
                if (destroyed || suppressSortClick) return;
                if (event.target?.closest?.("[data-m-vtable-resizer], [data-m-vtable-sort-btn]")) return;
                const nextDir = sortState && sortState.column_id === col.id && sortState.direction === "asc" ? "desc" : "asc";
                sortState = { column_id: col.id, direction: nextDir };
                updateSortIndicators();
                cfg.on_sort?.(col.id, nextDir);
              });
            }

            headRow.appendChild(th);
            headerCells.push(th);
          }
          syncGridTemplate();
          updateSortIndicators();
        }

        // ---- Row pool management ----
        function createSlot() {
          const tr = doc.createElement("tr");
          tr.setAttribute("role", "row");
          tr.setAttribute("data-m-vtable-row", "");
          tr.style.position = "absolute";
          tr.style.top = "0";
          tr.style.left = "0";
          tr.style.right = "0";
          tr.style.height = `${rowHeight}px`;
          tr.tabIndex = -1;
          tr.hidden = true;

          const cells = [];
          for (let c = 0; c < columns.length; c++) {
            const td = doc.createElement("td");
            td.setAttribute("role", "gridcell");
            if (colBaseClasses[c]) td.className = colBaseClasses[c];
            if (columns[c].align === "center") td.dataset.align = "center";
            tr.appendChild(td);
            cells.push(td);
          }
          tbody.appendChild(tr);
          return {
            tr,
            cells,
            rowIndex: -1,
            rowKey: null,
            rowRef: null,
            hidden: true,
            dirty: true,
            epoch: 0,
            selected: false,
            tabbable: false,
          };
        }

        function invalidatePool() {
          for (const slot of pool) {
            slot.rowIndex = -1;
            slot.rowKey = null;
            slot.rowRef = null;
            slot.dirty = true;
          }
        }

        function ensurePoolSize() {
          const visibleRows = Math.ceil(Math.max(viewportHeight, rowHeight) / rowHeight);
          const needed = Math.max(1, visibleRows + 2 * overscan + 1);
          if (pool.length >= needed) return;
          while (pool.length < needed) pool.push(createSlot());
          // Modulo index mapping changed when pool grew: rebind slots cleanly.
          invalidatePool();
        }

        function rebuildPoolCells() {
          for (const slot of pool) {
            const tr = slot.tr;
            while (tr.firstChild) tr.removeChild(tr.firstChild);
            slot.cells = [];
            for (let c = 0; c < columns.length; c++) {
              const td = doc.createElement("td");
              td.setAttribute("role", "gridcell");
              if (colBaseClasses[c]) td.className = colBaseClasses[c];
              if (columns[c].align === "center") td.dataset.align = "center";
              tr.appendChild(td);
              slot.cells.push(td);
            }
            slot.rowIndex = -1;
            slot.rowKey = null;
            slot.rowRef = null;
            slot.dirty = true;
          }
        }

        function applyRowClasses(tr, row) {
          let cls = "";
          if (cfg.row_highlight) {
            const hl = cfg.row_highlight(row);
            if (Number.isInteger(hl) && hl >= 1 && hl <= 8) cls = `m-highlight-${hl}`;
          }
          if (cfg.row_class) {
            const extra = cfg.row_class(row);
            if (typeof extra === "string" && extra.trim()) {
              cls = cls ? `${cls} ${extra.trim()}` : extra.trim();
            }
          }
          if (tr.className !== cls) tr.className = cls;
        }

        function paintSlot(slot, index, key, row, tabbableIndex) {
          if (slot.hidden) {
            slot.hidden = false;
            slot.tr.hidden = false;
          }
          if (slot.rowIndex !== index) {
            slot.rowIndex = index;
            slot.tr.style.transform = `translate3d(0, ${index * rowHeight}px, 0)`;
            slot.tr.setAttribute("aria-rowindex", String(index + 1));
            slot.tr.dataset.rowIndex = String(index);
          }
          if (slot.rowKey !== key || slot.rowRef !== row || slot.dirty) {
            slot.rowKey = key;
            slot.rowRef = row;
            slot.dirty = false;
            slot.tr.dataset.rowKey = key;
            applyRowClasses(slot.tr, row);
            for (let c = 0; c < columns.length; c++) {
              const td = slot.cells[c];
              const base = colBaseClasses[c];
              if (td.className !== base) td.className = base;
              columns[c].render(td, row, index);
            }
          }
          if (cfg.selection !== "none") {
            const isSelected = selectedKeys.has(key);
            if (slot.selected !== isSelected || !slot.tr.hasAttribute("aria-selected")) {
              slot.selected = isSelected;
              slot.tr.setAttribute("aria-selected", isSelected ? "true" : "false");
            }
          }
          const isTabbable = index === tabbableIndex;
          if (slot.tabbable !== isTabbable) {
            slot.tabbable = isTabbable;
            slot.tr.tabIndex = isTabbable ? 0 : -1;
          }
        }

        function syncBodyHeight() {
          const total = rowCount();
          table.setAttribute("aria-rowcount", String(total));
          tbody.style.height = `${total * rowHeight}px`;
          const showEmpty = total === 0 && cfg.empty_text.length > 0;
          emptyEl.hidden = !showEmpty;
        }

        function renderVisible() {
          if (destroyed) return;
          const total = rowCount();
          syncBodyHeight();
          if (total === 0) {
            for (const slot of pool) {
              if (!slot.hidden) {
                slot.hidden = true;
                slot.tr.hidden = true;
                slot.rowIndex = -1;
                slot.rowKey = null;
                slot.rowRef = null;
              }
            }
            return;
          }

          ensurePoolSize();
          const poolLen = pool.length;
          const scrollTop = Math.max(0, root.scrollTop || 0);
          const firstVisible = Math.floor(scrollTop / rowHeight);
          const visibleRows = Math.ceil(Math.max(viewportHeight, rowHeight) / rowHeight);
          const start = Math.max(0, firstVisible - overscan);
          const end = Math.min(total - 1, firstVisible + visibleRows + overscan - 1);

          const focusedIdx = focusedKey !== null ? indexOfKey(focusedKey) : -1;
          const tabbableIndex = focusedIdx >= start && focusedIdx <= end ? focusedIdx : start;

          renderEpoch++;
          for (let i = start; i <= end; i++) {
            const slot = pool[i % poolLen];
            slot.epoch = renderEpoch;
            paintSlot(slot, i, keyAt(i), rowAt(i), tabbableIndex);
          }
          for (let s = 0; s < poolLen; s++) {
            const slot = pool[s];
            if (slot.epoch !== renderEpoch && !slot.hidden) {
              slot.hidden = true;
              slot.tr.hidden = true;
              slot.rowIndex = -1;
              slot.rowKey = null;
              slot.rowRef = null;
            }
          }
        }

        function scheduleRender() {
          if (rafId || destroyed) return;
          rafId = raf(() => {
            rafId = 0;
            if (!destroyed) renderVisible();
          });
        }

        function measureViewport() {
          const h = thead.offsetHeight || thead.getBoundingClientRect?.().height || 0;
          if (h > 0) headerHeight = h;
          const totalH = root.clientHeight || root.getBoundingClientRect?.().height || 0;
          if (totalH > 0) {
            viewportHeight = Math.max(rowHeight, totalH - headerHeight);
          }
        }

        // ---- Selection helpers ----
        function orderedSelection() {
          if (selectedKeys.size === 0) return [];
          if (selectedKeys.size === 1) return [...selectedKeys];
          return [...selectedKeys].sort((a, b) => indexOfKey(a) - indexOfKey(b));
        }

        function emitSelection() {
          if (!cfg.on_select) return;
          const idx = focusedKey !== null ? indexOfKey(focusedKey) : -1;
          cfg.on_select(orderedSelection(), idx >= 0 ? rowAt(idx) : null);
        }

        function syncSelectionAttributes() {
          const focusedIdx = focusedKey !== null ? indexOfKey(focusedKey) : -1;
          for (const slot of pool) {
            if (slot.hidden || slot.rowKey === null) continue;
            if (cfg.selection !== "none") {
              const sel = selectedKeys.has(slot.rowKey);
              if (slot.selected !== sel) {
                slot.selected = sel;
                slot.tr.setAttribute("aria-selected", sel ? "true" : "false");
              }
            }
            const tab = slot.rowIndex === focusedIdx;
            if (slot.tabbable !== tab) {
              slot.tabbable = tab;
              slot.tr.tabIndex = tab ? 0 : -1;
            }
          }
        }

        function focusSlotForIndex(index) {
          if (pool.length === 0) return;
          const slot = pool[index % pool.length];
          if (slot && !slot.hidden && slot.rowIndex === index) {
            slot.tr.focus?.({ preventScroll: true });
          }
        }

        function selectRange(anchorIdx, targetIdx, additive) {
          const lo = Math.min(anchorIdx, targetIdx);
          const hi = Math.max(anchorIdx, targetIdx);
          if (!additive) selectedKeys.clear();
          for (let i = lo; i <= hi; i++) selectedKeys.add(keyAt(i));
        }

        function scrollToIndex(index, align = "nearest") {
          const total = rowCount();
          if (total === 0) return;
          const clamped = clamp(Math.trunc(index), 0, total - 1);
          const mode = SCROLL_ALIGNS.includes(align) ? align : "nearest";
          const rowTop = clamped * rowHeight;
          const rowBottom = rowTop + rowHeight;
          const currentTop = root.scrollTop || 0;
          let nextTop = currentTop;

          if (mode === "start") {
            nextTop = rowTop;
          } else if (mode === "center") {
            nextTop = Math.max(0, rowTop - (viewportHeight - rowHeight) / 2);
          } else {
            if (rowTop < currentTop) nextTop = rowTop;
            else if (rowBottom > currentTop + viewportHeight) nextTop = rowBottom - viewportHeight;
          }

          const maxScroll = Math.max(0, total * rowHeight - viewportHeight);
          root.scrollTop = clamp(Math.round(nextTop), 0, maxScroll);
          renderVisible();
        }

        // ---- Event listeners ----
        const cleanups = [];
        const listen = (target, type, fn, opts) => {
          target.addEventListener(type, fn, opts);
          cleanups.push(() => target.removeEventListener(type, fn, opts));
        };

        function cancelLongPress() {
          if (longPressTimer) {
            win.clearTimeout(longPressTimer);
            longPressTimer = 0;
          }
          longPressOrigin = null;
        }

        listen(
          root,
          "scroll",
          () => {
            cancelLongPress();
            scheduleRender();
          },
          { passive: true },
        );

        function rowFromEventTarget(target) {
          const tr = target?.closest?.("tr[data-m-vtable-row]");
          if (!tr) return null;
          const key = tr.dataset?.rowKey;
          if (key === undefined) return null;
          const index = indexOfKey(key);
          if (index < 0) return null;
          return { tr, key, index, row: rowAt(index) };
        }

        listen(tbody, "click", (event) => {
          if (destroyed) return;
          if (suppressNextClick) {
            suppressNextClick = false;
            event.preventDefault();
            event.stopPropagation();
            return;
          }
          const hit = rowFromEventTarget(event.target);
          if (!hit) return;

          if (cfg.selection === "none") {
            focusedKey = hit.key;
            syncSelectionAttributes();
            return;
          }

          if (cfg.selection === "single") {
            selectedKeys = new Set([hit.key]);
            focusedKey = hit.key;
            rangeAnchorKey = hit.key;
          } else {
            const anchorIdx = rangeAnchorKey !== null ? indexOfKey(rangeAnchorKey) : -1;
            if (event.shiftKey && anchorIdx >= 0) {
              selectRange(anchorIdx, hit.index, Boolean(event.metaKey || event.ctrlKey));
              focusedKey = hit.key;
            } else if (event.metaKey || event.ctrlKey) {
              if (selectedKeys.has(hit.key)) selectedKeys.delete(hit.key);
              else selectedKeys.add(hit.key);
              focusedKey = hit.key;
              rangeAnchorKey = hit.key;
            } else {
              selectedKeys = new Set([hit.key]);
              focusedKey = hit.key;
              rangeAnchorKey = hit.key;
            }
          }
          syncSelectionAttributes();
          hit.tr.focus?.({ preventScroll: true });
          emitSelection();
        });

        listen(tbody, "dblclick", (event) => {
          if (destroyed || !cfg.on_activate) return;
          const hit = rowFromEventTarget(event.target);
          if (!hit) return;
          cfg.on_activate(hit.row, hit.index);
        });

        listen(tbody, "contextmenu", (event) => {
          if (destroyed || !cfg.on_row_context) return;
          const hit = rowFromEventTarget(event.target);
          if (!hit) return;
          event.preventDefault();
          if (cfg.selection !== "none" && !selectedKeys.has(hit.key)) {
            selectedKeys = new Set([hit.key]);
            focusedKey = hit.key;
            rangeAnchorKey = hit.key;
            syncSelectionAttributes();
            emitSelection();
          }
          cfg.on_row_context(hit.row, { x: event.clientX, y: event.clientY, anchor: hit.tr });
        });

        if (cfg.on_row_context) {
          listen(
            tbody,
            "touchstart",
            (event) => {
              cancelLongPress();
              if (destroyed || !event.touches || event.touches.length !== 1) return;
              const hit = rowFromEventTarget(event.target);
              if (!hit) return;
              const touch = event.touches[0];
              longPressOrigin = { x: touch.clientX, y: touch.clientY };
              longPressTimer = win.setTimeout(() => {
                longPressTimer = 0;
                longPressOrigin = null;
                if (destroyed) return;
                const currentIdx = indexOfKey(hit.key);
                if (currentIdx < 0) return;
                suppressNextClick = true;
                if (cfg.selection !== "none" && !selectedKeys.has(hit.key)) {
                  selectedKeys = new Set([hit.key]);
                  focusedKey = hit.key;
                  rangeAnchorKey = hit.key;
                  syncSelectionAttributes();
                  emitSelection();
                }
                cfg.on_row_context(rowAt(currentIdx), { x: touch.clientX, y: touch.clientY, anchor: hit.tr });
              }, LONG_PRESS_MS);
            },
            { passive: true },
          );
          listen(
            tbody,
            "touchmove",
            (event) => {
              if (!longPressOrigin) return;
              if (!event.touches || event.touches.length !== 1) {
                cancelLongPress();
                return;
              }
              const touch = event.touches[0];
              const dx = touch.clientX - longPressOrigin.x;
              const dy = touch.clientY - longPressOrigin.y;
              if (dx * dx + dy * dy > LONG_PRESS_MOVE_PX * LONG_PRESS_MOVE_PX) {
                cancelLongPress();
              }
            },
            { passive: true },
          );
          listen(tbody, "touchend", cancelLongPress, { passive: true });
          listen(tbody, "touchcancel", cancelLongPress, { passive: true });
        }

        listen(root, "keydown", (event) => {
          if (destroyed) return;
          // Never steal keystrokes from focused inputs, textareas, selects, or editors.
          if (isEditable(event.target)) return;
          if (event.metaKey || event.ctrlKey || event.altKey) return;
          const total = rowCount();
          if (total === 0) return;

          const currentIdx = focusedKey !== null ? indexOfKey(focusedKey) : -1;
          const pageStep = Math.max(1, Math.floor(viewportHeight / rowHeight) - 1);
          let nextIdx = null;

          if (event.key === "ArrowDown" || event.key === "j") {
            nextIdx = currentIdx < 0 ? 0 : Math.min(total - 1, currentIdx + 1);
          } else if (event.key === "ArrowUp" || event.key === "k") {
            nextIdx = currentIdx < 0 ? total - 1 : Math.max(0, currentIdx - 1);
          } else if (event.key === "Home") {
            nextIdx = 0;
          } else if (event.key === "End") {
            nextIdx = total - 1;
          } else if (event.key === "PageDown") {
            nextIdx = currentIdx < 0 ? Math.min(total - 1, pageStep) : Math.min(total - 1, currentIdx + pageStep);
          } else if (event.key === "PageUp") {
            nextIdx = currentIdx < 0 ? 0 : Math.max(0, currentIdx - pageStep);
          } else if (event.key === "Enter") {
            if (currentIdx >= 0 && cfg.on_activate) {
              event.preventDefault();
              cfg.on_activate(rowAt(currentIdx), currentIdx);
            }
            return;
          } else {
            return;
          }

          event.preventDefault();
          const targetKey = keyAt(nextIdx);
          focusedKey = targetKey;
          if (cfg.selection === "single") {
            selectedKeys = new Set([targetKey]);
            rangeAnchorKey = targetKey;
          } else if (cfg.selection === "multiple") {
            const anchorIdx = rangeAnchorKey !== null ? indexOfKey(rangeAnchorKey) : -1;
            if (event.shiftKey && anchorIdx >= 0) {
              selectRange(anchorIdx, nextIdx, false);
            } else {
              selectedKeys = new Set([targetKey]);
              rangeAnchorKey = targetKey;
            }
          }
          scrollToIndex(nextIdx, "nearest");
          focusSlotForIndex(nextIdx);
          if (cfg.selection !== "none") emitSelection();
        });

        // ---- Single ResizeObserver caching viewportHeight ----
        let resizeObserver = null;
        if (typeof win.ResizeObserver === "function") {
          resizeObserver = new win.ResizeObserver((entries) => {
            if (destroyed) return;
            const entry = entries[entries.length - 1];
            const h = entry?.contentRect?.height ?? 0;
            if (h > 0) {
              const nextVH = Math.max(rowHeight, h - headerHeight);
              if (nextVH !== viewportHeight) {
                viewportHeight = nextVH;
                renderVisible();
              }
            }
          });
          resizeObserver.observe(root);
        }

        // ---- Column store & theme subscriptions ----
        let unsubColumns = null;
        if (cfg.column_store && typeof cfg.column_store.subscribe === "function") {
          unsubColumns = cfg.column_store.subscribe((saved) => {
            if (!destroyed) applyColumnWidthsFromStore(saved);
          });
        }

        let unsubTheme = null;
        if (cfg.explicitRowHeight === null && typeof win.marasi?.ui?.on_theme === "function") {
          unsubTheme = win.marasi.ui.on_theme((theme) => {
            if (destroyed) return;
            const nextH = theme.compact ? DEFAULT_TOUCH_ROW_HEIGHT : DEFAULT_DESKTOP_ROW_HEIGHT;
            if (nextH === rowHeight) return;
            rowHeight = nextH;
            table.style.setProperty("--vt-row-h", `${rowHeight}px`);
            for (const slot of pool) slot.tr.style.height = `${rowHeight}px`;
            invalidatePool();
            measureViewport();
            renderVisible();
          });
        }

        // ---- Initial mount ----
        buildHeader();
        measureViewport();
        syncBodyHeight();

        // ---- Public handle ----
        return {
          set_rows(nextRows) {
            if (destroyed) return;
            if (!Array.isArray(nextRows)) throw sdkError("invalid_argument", "rows must be an array");
            front = [];
            frontKeys = [];
            back = new Array(nextRows.length);
            backKeys = new Array(nextRows.length);
            keyToPos.clear();
            for (let i = 0; i < nextRows.length; i++) {
              const row = nextRows[i];
              const key = String(cfg.row_key(row));
              back[i] = row;
              backKeys[i] = key;
              keyToPos.set(key, i);
            }
            // Drop any selected/focused keys that are no longer present.
            if (selectedKeys.size > 0) {
              for (const k of selectedKeys) if (!keyToPos.has(k)) selectedKeys.delete(k);
            }
            if (focusedKey !== null && !keyToPos.has(focusedKey)) focusedKey = null;
            if (rangeAnchorKey !== null && !keyToPos.has(rangeAnchorKey)) rangeAnchorKey = null;

            invalidatePool();
            renderVisible();
          },

          append_rows(moreRows, options = {}) {
            if (destroyed) return;
            if (!Array.isArray(moreRows)) throw sdkError("invalid_argument", "rows must be an array");
            if (moreRows.length === 0) return;
            const stickToBottom = Boolean(options?.stick_to_bottom);
            const prevTotalHeight = rowCount() * rowHeight;
            const currentTop = root.scrollTop || 0;
            const wasAtBottom = stickToBottom && (prevTotalHeight <= viewportHeight || currentTop + viewportHeight >= prevTotalHeight - rowHeight);

            for (let i = 0; i < moreRows.length; i++) {
              const row = moreRows[i];
              const key = String(cfg.row_key(row));
              const existingPos = keyToPos.get(key);
              if (existingPos !== undefined) {
                setRowAtPos(existingPos, row);
                const idx = existingPos + front.length;
                if (pool.length > 0) {
                  const slot = pool[idx % pool.length];
                  if (slot && slot.rowIndex === idx) slot.dirty = true;
                }
              } else {
                const pos = back.length;
                back.push(row);
                backKeys.push(key);
                keyToPos.set(key, pos);
              }
            }

            syncBodyHeight();
            if (wasAtBottom) {
              root.scrollTop = Math.max(0, rowCount() * rowHeight - viewportHeight);
            }
            renderVisible();
          },

          prepend_rows(moreRows, options = {}) {
            if (destroyed) return;
            if (!Array.isArray(moreRows)) throw sdkError("invalid_argument", "rows must be an array");
            if (moreRows.length === 0) return;
            const preserveScroll = options?.preserve_scroll !== false;
            const prevScrollTop = root.scrollTop || 0;
            let added = 0;

            // Push in reverse so `moreRows[0]` ends up at logical index 0 (`front[front.length - 1]`).
            for (let i = moreRows.length - 1; i >= 0; i--) {
              const row = moreRows[i];
              const key = String(cfg.row_key(row));
              const existingPos = keyToPos.get(key);
              if (existingPos !== undefined) {
                setRowAtPos(existingPos, row);
              } else {
                const pos = -(front.length + 1);
                front.push(row);
                frontKeys.push(key);
                keyToPos.set(key, pos);
                added++;
              }
            }

            syncBodyHeight();
            if (preserveScroll && prevScrollTop > 0 && added > 0) {
              root.scrollTop = prevScrollTop + added * rowHeight;
            }
            // Logical indices shifted by `added`: rebind visible pool slots.
            invalidatePool();
            renderVisible();
          },

          update_row(key, row) {
            if (destroyed) return;
            const k = String(key);
            const pos = keyToPos.get(k);
            if (pos === undefined) return;
            setRowAtPos(pos, row);
            const idx = pos + front.length;
            if (pool.length === 0) return;
            const slot = pool[idx % pool.length];
            if (slot && !slot.hidden && slot.rowIndex === idx && slot.rowKey === k) {
              slot.dirty = true;
              const focusedIdx = focusedKey !== null ? indexOfKey(focusedKey) : -1;
              paintSlot(slot, idx, k, row, focusedIdx);
            }
          },

          set_columns(nextColumns) {
            if (destroyed) return;
            if (!Array.isArray(nextColumns) || nextColumns.length === 0) {
              throw sdkError("invalid_argument", "columns must be a non-empty array");
            }
            columns = nextColumns.map(validateColumn);
            colBaseClasses = columns.map(cellBaseClass);
            if (sortState && !columns.some((c) => c.id === sortState.column_id)) {
              sortState = null;
            }
            applyColumnWidthsFromStore(savedStoreWidths);
            buildHeader();
            rebuildPoolCells();
            measureViewport();
            renderVisible();
          },

          set_selection(keys, options = {}) {
            if (destroyed) return;
            if (!Array.isArray(keys)) throw sdkError("invalid_argument", "keys must be an array");
            selectedKeys.clear();
            if (cfg.selection !== "none") {
              const limit = cfg.selection === "single" ? 1 : keys.length;
              for (let i = 0; i < keys.length && selectedKeys.size < limit; i++) {
                const k = String(keys[i]);
                if (keyToPos.has(k)) selectedKeys.add(k);
              }
            }
            const first = selectedKeys.size > 0 ? [...selectedKeys][0] : null;
            focusedKey = first;
            rangeAnchorKey = first;
            syncSelectionAttributes();
            if (options?.scroll && first !== null) {
              const idx = indexOfKey(first);
              if (idx >= 0) scrollToIndex(idx, "nearest");
            }
          },

          get_selection() {
            return orderedSelection();
          },

          scroll_to_key(key, align = "nearest") {
            if (destroyed) return;
            const idx = indexOfKey(String(key));
            if (idx >= 0) scrollToIndex(idx, align);
          },

          scroll_to_index(index, align = "nearest") {
            if (destroyed) return;
            if (typeof index !== "number" || !Number.isFinite(index)) {
              throw sdkError("invalid_argument", "index must be a number");
            }
            scrollToIndex(index, align);
          },

          refresh() {
            if (destroyed) return;
            measureViewport();
            invalidatePool();
            renderVisible();
          },

          destroy() {
            if (destroyed) return;
            destroyed = true;
            if (rafId) {
              caf(rafId);
              rafId = 0;
            }
            cancelLongPress();
            activeResizeCancel?.();
            activeResizeCancel = null;
            resizeObserver?.disconnect();
            resizeObserver = null;
            unsubColumns?.();
            unsubColumns = null;
            unsubTheme?.();
            unsubTheme = null;
            for (const off of cleanups) off();
            cleanups.length = 0;
            root.remove?.();
            pool = [];
            headerCells = [];
          },
        };
      },
    },
  };
}

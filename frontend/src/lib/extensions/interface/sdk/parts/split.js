// Native split container: `marasi.ui.create_split(container, config?) -> SplitHandle`.
// Reuses Marasi App's rAF-coalesced `resizeDrag.js` with zero per-frame layout
// reads during drag (GPU translate3d preview, committed once on release).
import { startResizeDrag } from "../../../../resizeDrag.js";

const DIRECTIONS = ["horizontal", "vertical"];
const DEFAULT_MIN = 80;
const DEFAULT_RATIO = 0.5;

function sdkError(code, message) {
  return Object.assign(new Error(message), { code });
}

function checkContainer(container) {
  if (!container || typeof container !== "object" || container.nodeType !== 1) {
    throw sdkError("invalid_argument", "container must be an HTML element");
  }
}

function checkFiniteNumber(value, name) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw sdkError("invalid_argument", `${name} must be a finite number`);
  }
  return value;
}

function checkStore(store) {
  if (store === undefined || store === null) return null;
  if (typeof store !== "object" || typeof store.subscribe !== "function" || typeof store.set !== "function") {
    throw sdkError("invalid_argument", "store must be a writable store");
  }
  return store;
}

function clampRatio(value, totalSize, minA, minB) {
  let lo = 0.05;
  let hi = 0.95;
  if (totalSize > 0) {
    lo = Math.min(0.95, Math.max(0, minA / totalSize));
    hi = Math.max(lo, Math.min(1, 1 - minB / totalSize));
  }
  return Math.max(lo, Math.min(hi, value));
}

export function split(_link, win) {
  function create_split(container, config = {}) {
    checkContainer(container);
    if (config !== undefined && (typeof config !== "object" || config === null || Array.isArray(config))) {
      throw sdkError("invalid_argument", "config must be an object");
    }
    const direction = config.direction ?? "horizontal";
    if (!DIRECTIONS.includes(direction)) {
      throw sdkError("invalid_argument", `direction must be ${DIRECTIONS.map((d) => `"${d}"`).join(" or ")}`);
    }
    const minA = config.min_a !== undefined ? Math.max(0, checkFiniteNumber(config.min_a, "min_a")) : DEFAULT_MIN;
    const minB = config.min_b !== undefined ? Math.max(0, checkFiniteNumber(config.min_b, "min_b")) : DEFAULT_MIN;
    const stackOnCompact = config.stack_on_compact !== undefined ? Boolean(config.stack_on_compact) : true;
    const store = checkStore(config.store);
    const onChange = config.on_change;
    if (onChange !== undefined && typeof onChange !== "function") {
      throw sdkError("invalid_argument", "on_change must be a function");
    }

    let ratio = config.ratio !== undefined ? clampRatio(checkFiniteNumber(config.ratio, "ratio"), 0, minA, minB) : DEFAULT_RATIO;
    let destroyed = false;
    let stopDrag = null;
    let stacked = false;
    let writingStore = false;

    const doc = container.ownerDocument ?? win.document;
    const isHoriz = direction === "horizontal";

    const root = doc.createElement("div");
    root.setAttribute("data-m-split", "");
    root.setAttribute("data-direction", direction);

    const first = doc.createElement("div");
    first.setAttribute("data-m-split-pane", "first");

    const handle = doc.createElement("div");
    handle.className = isHoriz ? "m-splitter-h" : "m-splitter-v";
    handle.setAttribute("data-m-split-handle", "");
    handle.setAttribute("role", "separator");
    handle.setAttribute("tabindex", "0");
    handle.setAttribute("aria-orientation", isHoriz ? "vertical" : "horizontal");
    handle.setAttribute("aria-label", isHoriz ? "Resize horizontal split" : "Resize vertical split");
    handle.setAttribute("aria-valuemin", "0");
    handle.setAttribute("aria-valuemax", "100");

    const second = doc.createElement("div");
    second.setAttribute("data-m-split-pane", "second");

    root.appendChild(first);
    root.appendChild(handle);
    root.appendChild(second);
    container.appendChild(root);

    function applyRatio() {
      const pct = Math.round(ratio * 100);
      handle.setAttribute("aria-valuenow", String(pct));
      if (stacked) {
        first.style.flexBasis = "";
      } else {
        first.style.flexBasis = `${(ratio * 100).toFixed(4)}%`;
      }
    }

    function applyCompact(compact) {
      const nextStacked = isHoriz && stackOnCompact && Boolean(compact);
      if (nextStacked === stacked) return;
      stacked = nextStacked;
      if (stacked) {
        stopDrag?.();
        root.setAttribute("data-stacked", "true");
        handle.hidden = true;
      } else {
        root.removeAttribute("data-stacked");
        handle.hidden = false;
      }
      applyRatio();
    }

    function commitRatio(next, { notify = true } = {}) {
      const clamped = Math.round(next * 10000) / 10000;
      if (clamped === ratio) return;
      ratio = clamped;
      applyRatio();
      if (store) {
        writingStore = true;
        try {
          store.set(ratio);
        } finally {
          writingStore = false;
        }
      }
      if (notify) onChange?.(ratio);
    }

    function onPointerDown(event) {
      if (destroyed || stacked) return;
      if (event.button !== undefined && event.button !== 0) return;
      event.preventDefault();
      // Cache container dimensions ONCE on pointerdown: zero layout reads per frame.
      const rect = root.getBoundingClientRect();
      const total = isHoriz ? rect.width : rect.height;
      if (!total) return;
      const origin = isHoriz ? rect.left : rect.top;
      const startRatio = ratio;
      let liveRatio = startRatio;

      handle.setAttribute("data-dragging", "true");
      handle.style.willChange = "transform";

      stopDrag?.();
      stopDrag = startResizeDrag({
        axis: isHoriz ? "col" : "row",
        startX: event.clientX,
        startY: event.clientY,
        win,
        doc,
        raf: win.requestAnimationFrame?.bind(win) ?? requestAnimationFrame,
        caf: win.cancelAnimationFrame?.bind(win) ?? cancelAnimationFrame,
        onFrame: (x, y) => {
          const pos = isHoriz ? x : y;
          const next = clampRatio((pos - origin) / total, total, minA, minB);
          if (next === liveRatio) return;
          liveRatio = next;
          const delta = Math.round((next - startRatio) * total);
          handle.style.transform = isHoriz ? `translate3d(${delta}px, 0, 0)` : `translate3d(0, ${delta}px, 0)`;
        },
        onEnd: (x, y) => {
          stopDrag = null;
          handle.removeAttribute("data-dragging");
          handle.style.willChange = "";
          handle.style.transform = "";
          const pos = isHoriz ? x : y;
          const finalRatio = clampRatio((pos - origin) / total, total, minA, minB);
          commitRatio(finalRatio, { notify: true });
        },
      });
    }

    function onKeyDown(event) {
      if (destroyed || stacked) return;
      const step = event.shiftKey ? 0.1 : 0.05;
      const rect = root.getBoundingClientRect();
      const total = isHoriz ? rect.width : rect.height;
      let next = null;
      if ((isHoriz && event.key === "ArrowLeft") || (!isHoriz && event.key === "ArrowUp")) {
        next = clampRatio(ratio - step, total, minA, minB);
      } else if ((isHoriz && event.key === "ArrowRight") || (!isHoriz && event.key === "ArrowDown")) {
        next = clampRatio(ratio + step, total, minA, minB);
      } else if (event.key === "Home") {
        next = clampRatio(0, total, minA, minB);
      } else if (event.key === "End") {
        next = clampRatio(1, total, minA, minB);
      }
      if (next === null) return;
      event.preventDefault();
      commitRatio(next, { notify: true });
    }

    handle.addEventListener("pointerdown", onPointerDown);
    handle.addEventListener("keydown", onKeyDown);

    const stopStore = store
      ? store.subscribe((value) => {
          if (destroyed || writingStore) return;
          if (typeof value !== "number" || !Number.isFinite(value)) return;
          const rect = root.getBoundingClientRect?.() ?? { width: 0, height: 0 };
          const total = isHoriz ? rect.width : rect.height;
          ratio = clampRatio(value, total, minA, minB);
          applyRatio();
        })
      : null;

    applyRatio();
    const initialTheme = win.marasi?.ui?.theme;
    applyCompact(initialTheme?.compact);
    const stopTheme = typeof win.marasi?.ui?.on_theme === "function" ? win.marasi.ui.on_theme((t) => applyCompact(t.compact)) : null;

    return Object.freeze({
      get first() {
        return first;
      },
      get second() {
        return second;
      },
      get ratio() {
        return ratio;
      },
      set_ratio(next) {
        if (destroyed) return;
        const value = checkFiniteNumber(next, "ratio");
        const rect = root.getBoundingClientRect?.() ?? { width: 0, height: 0 };
        const total = isHoriz ? rect.width : rect.height;
        commitRatio(clampRatio(value, total, minA, minB), { notify: false });
      },
      destroy() {
        if (destroyed) return;
        destroyed = true;
        stopDrag?.();
        stopDrag = null;
        stopStore?.();
        stopTheme?.();
        handle.removeEventListener("pointerdown", onPointerDown);
        handle.removeEventListener("keydown", onKeyDown);
        root.remove();
      },
    });
  }

  return {
    ui: {
      /** Creates a resizable horizontal or vertical split container. */
      create_split,
    },
  };
}

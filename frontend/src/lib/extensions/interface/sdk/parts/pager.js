// Touch pager: `marasi.ui.create_pager(container, config) -> PagerHandle`.
// Reuses `paneSwipe.js` (and Ledger drawer thresholds from `drawerSwipe.js`)
// with nested pager handoff (`tabsTakeSwipe` / `panesTakeSwipe`), continuous
// dock edge-swipe handoff (`pull_left` / `pull_right`), and `editorSelectionHeld`
// suppression without pulling `@codemirror/view` into the base SDK bundle.
import { beginPager, dragOffset, endPager, movePager, panesTakeSwipe, tabsTakeSwipe } from "../../../../paneSwipe.js";

const SWIPE_MODES = ["compact", "always", "never"];
const TRANSITION = "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)";

// Maps each mounted pager stage element to its live state so nested pagers
// coordinate boundary swipes via `tabsTakeSwipe` / `panesTakeSwipe`.
const pagerRegistry = new WeakMap();

function sdkError(code, message) {
  return Object.assign(new Error(message), { code });
}

function checkContainer(container) {
  if (!container || typeof container !== "object" || container.nodeType !== 1) {
    throw sdkError("invalid_argument", "container must be an HTML element");
  }
}

function validatePanes(panes) {
  if (!Array.isArray(panes) || panes.length === 0) {
    throw sdkError("invalid_argument", "panes must be a non-empty array");
  }
  const seen = new Set();
  return panes.map((pane) => {
    if (!pane || typeof pane !== "object" || Array.isArray(pane)) {
      throw sdkError("invalid_argument", "each pane must be an object");
    }
    if (typeof pane.id !== "string" || !pane.id) {
      throw sdkError("invalid_argument", "each pane must have a non-empty id");
    }
    if (seen.has(pane.id)) {
      throw sdkError("invalid_argument", `duplicate pane id "${pane.id}"`);
    }
    seen.add(pane.id);
    if (typeof pane.label !== "string") {
      throw sdkError("invalid_argument", "each pane must have a label");
    }
    if (pane.badge !== undefined && pane.badge !== null && typeof pane.badge !== "string") {
      throw sdkError("invalid_argument", "pane badge must be a string");
    }
    return { id: pane.id, label: pane.label, badge: pane.badge ?? undefined };
  });
}

function validateHandoff(handoff, name) {
  if (handoff === undefined || handoff === null) return null;
  if (
    typeof handoff !== "object" ||
    typeof handoff.move !== "function" ||
    typeof handoff.end !== "function" ||
    typeof handoff.cancel !== "function"
  ) {
    throw sdkError("invalid_argument", `${name} must be a DockPullHandoff`);
  }
  return handoff;
}

function findInnerPager(target, outerStage) {
  let el = target;
  while (el && el !== outerStage) {
    const info = pagerRegistry.get(el);
    if (info && info.swipeEnabled()) return info;
    el = el.parentElement;
  }
  return null;
}

function hasOuterPager(stageEl) {
  let el = stageEl.parentElement;
  while (el) {
    const info = pagerRegistry.get(el);
    if (info && info.swipeEnabled()) return true;
    el = el.parentElement;
  }
  return false;
}

export function pager(_link, win, { internal } = {}) {
  const hasEditorSelection = (within) => Boolean(internal?.hasEditorSelection?.(within));

  function create_pager(container, config) {
    checkContainer(container);
    if (typeof config !== "object" || config === null || Array.isArray(config)) {
      throw sdkError("invalid_argument", "config must be an object");
    }
    let panes = validatePanes(config.panes);
    const showTabs = config.tabs !== undefined ? Boolean(config.tabs) : true;
    const swipeMode = config.swipe ?? "compact";
    if (!SWIPE_MODES.includes(swipeMode)) {
      throw sdkError("invalid_argument", `swipe must be ${SWIPE_MODES.map((m) => `"${m}"`).join(", ")}`);
    }
    const pullLeft = validateHandoff(config.pull_left, "pull_left");
    const pullRight = validateHandoff(config.pull_right, "pull_right");
    const onChange = config.on_change;
    if (onChange !== undefined && typeof onChange !== "function") {
      throw sdkError("invalid_argument", "on_change must be a function");
    }

    const doc = container.ownerDocument ?? win.document;
    const raf = win.requestAnimationFrame?.bind(win) ?? requestAnimationFrame;
    const caf = win.cancelAnimationFrame?.bind(win) ?? cancelAnimationFrame;
    const now = () => win.performance?.now?.() ?? Date.now();

    let activeId = config.active && panes.some((p) => p.id === config.active) ? config.active : panes[0].id;
    let activeIndex = panes.findIndex((p) => p.id === activeId);
    let isCompact = Boolean(win.marasi?.ui?.theme?.compact);
    let destroyed = false;

    const root = doc.createElement("div");
    root.setAttribute("data-m-pager", "");

    let tabsEl = null;
    if (showTabs) {
      tabsEl = doc.createElement("div");
      tabsEl.className = "m-tabs";
      tabsEl.setAttribute("role", "tablist");
      tabsEl.setAttribute("aria-label", "Panes");
      tabsEl.setAttribute("data-m-pager-tabs", "");
      root.appendChild(tabsEl);
    }

    const stageEl = doc.createElement("div");
    stageEl.setAttribute("data-m-pager-stage", "");
    const trackEl = doc.createElement("div");
    trackEl.setAttribute("data-m-pager-track", "");
    stageEl.appendChild(trackEl);
    root.appendChild(stageEl);
    container.appendChild(root);

    const paneEls = new Map();
    const tabBtns = new Map();

    const swipeEnabled = () => {
      if (destroyed || swipeMode === "never") return false;
      if (swipeMode === "always") return true;
      return isCompact;
    };

    pagerRegistry.set(stageEl, {
      get index() {
        return activeIndex;
      },
      get count() {
        return panes.length;
      },
      swipeEnabled,
    });

    function applyResting(animate) {
      trackEl.style.transition = animate ? TRANSITION : "none";
      trackEl.style.transform = `translate3d(${-activeIndex * 100}%, 0, 0)`;
      trackEl.style.willChange = "";
    }

    function syncAriaAndTabs() {
      for (let i = 0; i < panes.length; i++) {
        const def = panes[i];
        const isCurrent = i === activeIndex;
        const paneEl = paneEls.get(def.id);
        if (paneEl) {
          paneEl.setAttribute("aria-hidden", String(!isCurrent));
          paneEl.inert = !isCurrent;
        }
        const btn = tabBtns.get(def.id);
        if (btn) {
          btn.setAttribute("aria-selected", String(isCurrent));
          btn.tabIndex = isCurrent ? 0 : -1;
        }
      }
    }

    function rebuildDom() {
      const keepIds = new Set(panes.map((p) => p.id));
      for (const [id, el] of [...paneEls.entries()]) {
        if (!keepIds.has(id)) {
          el.remove();
          paneEls.delete(id);
        }
      }
      if (tabsEl) {
        while (tabsEl.firstChild) tabsEl.removeChild(tabsEl.firstChild);
        tabBtns.clear();
      }
      for (const def of panes) {
        let paneEl = paneEls.get(def.id);
        if (!paneEl) {
          paneEl = doc.createElement("div");
          paneEl.setAttribute("data-m-pager-pane", "");
          paneEl.setAttribute("data-pane-id", def.id);
          paneEl.setAttribute("role", "tabpanel");
          paneEls.set(def.id, paneEl);
        }
        trackEl.appendChild(paneEl);

        if (tabsEl) {
          const btn = doc.createElement("button");
          btn.type = "button";
          btn.setAttribute("role", "tab");
          btn.setAttribute("data-pane-id", def.id);
          const labelSpan = doc.createElement("span");
          labelSpan.textContent = def.label;
          btn.appendChild(labelSpan);
          if (def.badge !== undefined && def.badge !== "") {
            const badgeEl = doc.createElement("span");
            badgeEl.className = "m-badge";
            badgeEl.setAttribute("data-m-pager-badge", "");
            badgeEl.textContent = def.badge;
            btn.appendChild(badgeEl);
          }
          tabsEl.appendChild(btn);
          tabBtns.set(def.id, btn);
        }
      }
      syncAriaAndTabs();
    }

    function activateIndex(nextIdx, { animate = true, notify = false } = {}) {
      const clamped = Math.max(0, Math.min(panes.length - 1, nextIdx));
      const changed = clamped !== activeIndex;
      activeIndex = clamped;
      activeId = panes[activeIndex].id;
      syncAriaAndTabs();
      applyResting(animate);
      if (changed && notify) onChange?.(activeId, activeIndex);
    }

    function onTabsClick(event) {
      if (destroyed || !tabsEl) return;
      const btn = event.target.closest?.('[role="tab"]');
      if (!btn || !tabsEl.contains(btn)) return;
      const id = btn.getAttribute("data-pane-id");
      const idx = panes.findIndex((p) => p.id === id);
      if (idx >= 0) activateIndex(idx, { animate: true, notify: true });
    }

    function onTabsKeyDown(event) {
      if (destroyed || !tabsEl) return;
      const btn = event.target.closest?.('[role="tab"]');
      if (!btn || !tabsEl.contains(btn)) return;
      const current = panes.findIndex((p) => p.id === btn.getAttribute("data-pane-id"));
      if (current < 0) return;
      let targetIdx = null;
      if (event.key === "ArrowRight") targetIdx = (current + 1) % panes.length;
      else if (event.key === "ArrowLeft") targetIdx = (current - 1 + panes.length) % panes.length;
      else if (event.key === "Home") targetIdx = 0;
      else if (event.key === "End") targetIdx = panes.length - 1;
      if (targetIdx === null) return;
      event.preventDefault();
      activateIndex(targetIdx, { animate: true, notify: true });
      tabBtns.get(panes[targetIdx].id)?.focus?.();
    }

    // ---- Touch swipe handling ----

    let gesture = null;
    let frame = 0;
    let handoff = null; // null | false | DockPullHandoff
    let startTarget = null;
    let taken = null;
    let moveAttached = false;
    const passive = { passive: true };
    const active = { passive: false };

    function detachActiveTouch() {
      if (!moveAttached) return;
      moveAttached = false;
      stageEl.removeEventListener("touchmove", onTouchMove, active);
      stageEl.removeEventListener("touchend", onTouchEnd, passive);
      stageEl.removeEventListener("touchcancel", onTouchCancel, passive);
    }

    function paint() {
      frame = 0;
      if (!gesture) return;
      const dx = dragOffset(gesture, activeIndex, panes.length);
      trackEl.style.transition = "none";
      trackEl.style.transform = `translate3d(calc(${-activeIndex * 100}% + ${dx}px), 0, 0)`;
    }

    function resetSwipe({ restore = true } = {}) {
      if (handoff) handoff.cancel();
      if (frame) {
        caf(frame);
        frame = 0;
      }
      gesture = null;
      handoff = null;
      startTarget = null;
      taken = null;
      stageEl.removeAttribute("data-swiping");
      detachActiveTouch();
      if (restore) applyResting(true);
    }

    function takesSwipe(dx, target) {
      const inner = findInnerPager(target, stageEl);
      if (inner) {
        return tabsTakeSwipe({ dx, paneIndex: inner.index, paneCount: inner.count });
      }
      if (hasOuterPager(stageEl)) {
        return panesTakeSwipe({ dx, paneIndex: activeIndex, paneCount: panes.length, inTabs: true });
      }
      return true;
    }

    function onTouchStart(event) {
      if (!swipeEnabled() || event.touches.length !== 1 || hasEditorSelection(stageEl)) {
        if (gesture) resetSwipe();
        return;
      }
      if (frame) {
        caf(frame);
        frame = 0;
      }
      const touch = event.touches[0];
      gesture = beginPager({ x: touch.clientX, y: touch.clientY, time: now() });
      startTarget = event.target;
      handoff = null;
      taken = null;
      if (!moveAttached) {
        moveAttached = true;
        stageEl.addEventListener("touchmove", onTouchMove, active);
        stageEl.addEventListener("touchend", onTouchEnd, passive);
        stageEl.addEventListener("touchcancel", onTouchCancel, passive);
      }
    }

    function onTouchMove(event) {
      if (!gesture || event.touches.length !== 1) return;
      const touch = event.touches[0];
      const step = movePager(gesture, { x: touch.clientX, y: touch.clientY, time: now() });
      gesture = step.gesture;
      if (gesture.axis === "y") {
        resetSwipe({ restore: false });
        return;
      }
      if (!step.preventDefault) return;
      if (taken === null) {
        taken = !hasEditorSelection(stageEl) && takesSwipe(gesture.dx, startTarget);
      }
      if (!taken) {
        resetSwipe({ restore: false });
        return;
      }
      if (event.cancelable) event.preventDefault();

      if (handoff === null) {
        if (activeIndex === 0 && gesture.dx > 0 && pullLeft?.move(gesture)) {
          handoff = pullLeft;
        } else if (activeIndex === panes.length - 1 && gesture.dx < 0 && pullRight?.move(gesture)) {
          handoff = pullRight;
        } else {
          handoff = false;
        }
      } else if (handoff) {
        handoff.move(gesture);
      }
      if (handoff) return;

      stageEl.setAttribute("data-swiping", "true");
      trackEl.style.willChange = "transform";
      if (!frame) frame = raf(paint);
    }

    function onTouchEnd() {
      if (!gesture) {
        detachActiveTouch();
        return;
      }
      if (handoff) {
        const activeHandoff = handoff;
        const finished = gesture;
        handoff = null;
        resetSwipe({ restore: false });
        activeHandoff.end(finished);
        return;
      }
      const finished = gesture;
      const nextIdx = endPager(finished, activeIndex, panes.length);
      resetSwipe({ restore: false });
      activateIndex(nextIdx, { animate: true, notify: true });
    }

    function onTouchCancel() {
      resetSwipe({ restore: true });
    }

    tabsEl?.addEventListener("click", onTabsClick);
    tabsEl?.addEventListener("keydown", onTabsKeyDown);
    stageEl.addEventListener("touchstart", onTouchStart, passive);

    const stopTheme =
      typeof win.marasi?.ui?.on_theme === "function"
        ? win.marasi.ui.on_theme((theme) => {
            isCompact = Boolean(theme?.compact);
            if (!swipeEnabled() && gesture) resetSwipe({ restore: true });
          })
        : null;

    rebuildDom();
    applyResting(false);

    return Object.freeze({
      pane(id) {
        const el = paneEls.get(id);
        if (!el) throw sdkError("invalid_argument", `unknown pane id "${String(id)}"`);
        return el;
      },
      set_active(id, options) {
        if (destroyed) return;
        const idx = panes.findIndex((p) => p.id === id);
        if (idx < 0) throw sdkError("invalid_argument", `unknown pane id "${String(id)}"`);
        activateIndex(idx, { animate: options?.animate !== false, notify: false });
      },
      set_panes(nextPanes) {
        if (destroyed) return;
        panes = validatePanes(nextPanes);
        const found = panes.findIndex((p) => p.id === activeId);
        activeIndex = found >= 0 ? found : 0;
        activeId = panes[activeIndex].id;
        rebuildDom();
        applyResting(false);
      },
      get active() {
        return activeId;
      },
      destroy() {
        if (destroyed) return;
        destroyed = true;
        resetSwipe({ restore: false });
        stopTheme?.();
        pagerRegistry.delete(stageEl);
        tabsEl?.removeEventListener("click", onTabsClick);
        tabsEl?.removeEventListener("keydown", onTabsKeyDown);
        stageEl.removeEventListener("touchstart", onTouchStart, passive);
        root.remove();
      },
    });
  }

  return {
    ui: {
      /** Creates a GPU-composited touch pager with tab bar, nested pager handoff, dock handoff, and editor selection guard. */
      create_pager,
    },
  };
}

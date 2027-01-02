// Main-layout collapsible sidebar: `marasi.ui.create_dock(container, config) -> DockHandle`.
// Reuses Marasi App's `dock.js`, `dockSwipe.js`, `paneSwipe.js`, and `resizeDrag.js`:
// - Desktop: 44px collapsed strip, drag-to-resize with snap-collapse under `snap_width`, optional `peek_on_hover`.
// - Wide touch (`mobile && !compact`): edge-swipe push (`pushReveal` / `pushStyles`).
// - Phone (`compact`): overlay + scrim + `data-dock-pick` close + `on_back` close + `translate3d` swipe.
import { DOCK_DEFAULT, DOCK_SNAP, DOCK_STRIP, dragWidth, settleDrag, toggleDock } from "../../../../dock/dock.js";
import { pullCommits, pullMode, pullTransform, pushReveal, pushStyles } from "../../../../dock/dockSwipe.js";
import { beginPager, movePager } from "../../../../paneSwipe.js";
import { startResizeDrag } from "../../../../resizeDrag.js";
import { buildIconSvg } from "./icons.js";

const SIDES = ["left", "right"];
const SETTLE_MS = 180;
const PEEK_OPEN_MS = 150;
const PEEK_CLOSE_MS = 250;

function sdkError(code, message) {
  return Object.assign(new Error(message), { code });
}

function checkContainer(container) {
  if (!container || typeof container !== "object" || container.nodeType !== 1) {
    throw sdkError("invalid_argument", "container must be an HTML element");
  }
}

function checkPositive(value, name) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw sdkError("invalid_argument", `${name} must be a positive number`);
  }
  return Math.round(value);
}

function checkStore(store) {
  if (store === undefined || store === null) return null;
  if (typeof store !== "object" || typeof store.subscribe !== "function" || typeof store.set !== "function") {
    throw sdkError("invalid_argument", "store must be a writable store");
  }
  return store;
}

function panelTransformForSide(side, mode, dx, settle = null) {
  if (side === "left") return pullTransform(mode, dx, settle);
  // Mirror for right-hand overlay panel: rests at 0 when open, +100% when closed.
  if (settle === "open") return "translate3d(0, 0, 0)";
  if (settle === "closed") return "translate3d(100%, 0, 0)";
  const shift = mode === "open" ? `calc(100% + ${Math.min(0, dx)}px)` : `${Math.max(0, dx)}px`;
  return `translate3d(max(0px, min(100%, ${shift})), 0, 0)`;
}

function mirrorGestureForSide(side, gesture) {
  if (side === "left" || !gesture) return gesture;
  return { ...gesture, dx: -gesture.dx, velocityX: -gesture.velocityX };
}

export function dock(_link, win) {
  function create_dock(container, config) {
    checkContainer(container);
    if (typeof config !== "object" || config === null || Array.isArray(config)) {
      throw sdkError("invalid_argument", "config must be an object");
    }
    if (typeof config.label !== "string" || !config.label.trim()) {
      throw sdkError("invalid_argument", "label must be a non-empty string");
    }
    const side = config.side ?? "left";
    if (!SIDES.includes(side)) {
      throw sdkError("invalid_argument", `side must be ${SIDES.map((s) => `"${s}"`).join(" or ")}`);
    }
    const maxWidth = config.max_width !== undefined ? checkPositive(config.max_width, "max_width") : 560;
    const snapWidth = config.snap_width !== undefined ? checkPositive(config.snap_width, "snap_width") : DOCK_SNAP;
    const defaultWidth = Math.min(maxWidth, config.width !== undefined ? checkPositive(config.width, "width") : DOCK_DEFAULT);
    const limits = { default: defaultWidth, max: maxWidth, snap: snapWidth };
    const peekOnHover = Boolean(config.peek_on_hover);
    const searchInput = config.search_input;
    if (searchInput !== undefined && typeof searchInput !== "function") {
      throw sdkError("invalid_argument", "search_input must be a function");
    }
    const store = checkStore(config.store);
    const closeOnPick = config.close_on_pick !== undefined ? Boolean(config.close_on_pick) : true;
    const closeOnBack = config.close_on_back !== undefined ? Boolean(config.close_on_back) : true;
    const onChange = config.on_change;
    if (onChange !== undefined && typeof onChange !== "function") {
      throw sdkError("invalid_argument", "on_change must be a function");
    }

    const doc = container.ownerDocument ?? win.document;
    const raf = win.requestAnimationFrame?.bind(win) ?? requestAnimationFrame;
    const caf = win.cancelAnimationFrame?.bind(win) ?? cancelAnimationFrame;
    const setTimer = win.setTimeout?.bind(win) ?? setTimeout;
    const clearTimer = win.clearTimeout?.bind(win) ?? clearTimeout;
    const now = () => win.performance?.now?.() ?? Date.now();

    const getTheme = () => win.marasi?.ui?.theme ?? { compact: false, mobile: false };
    let isCompact = Boolean(getTheme().compact);
    let isMobile = Boolean(getTheme().mobile || isCompact);
    const explicitCollapsed = config.collapsed !== undefined;
    let autoCollapsedOnce = false;

    let state = {
      width: defaultWidth,
      collapsed: explicitCollapsed ? Boolean(config.collapsed) : isMobile,
    };
    if (!explicitCollapsed && isMobile) autoCollapsedOnce = true;

    let peeking = false;
    let dragging = false;
    let snapCollapse = false;
    let pulling = null; // { mode, dx, settle, panelWidth }
    let pendingPull = null;
    let pullFrame = 0;
    let settleTimer = 0;
    let peekTimer = 0;
    let stopResizeDrag = null;
    let destroyed = false;
    let writingStore = false;

    const root = doc.createElement("div");
    root.setAttribute("data-m-dock", "");
    root.setAttribute("data-side", side);

    // 44px collapsed vertical strip.
    const stripEl = doc.createElement("aside");
    stripEl.setAttribute("data-m-dock-strip", "");
    stripEl.setAttribute("aria-label", config.label);
    stripEl.title = `Show ${config.label}`;

    const expandBtn = doc.createElement("button");
    expandBtn.type = "button";
    expandBtn.setAttribute("data-m-dock-btn", "");
    expandBtn.setAttribute("data-m-dock-expand", "");
    expandBtn.setAttribute("aria-label", `Expand ${config.label}`);
    expandBtn.title = `Expand ${config.label}`;
    expandBtn.appendChild(buildIconSvg(doc, side === "left" ? "panel-left-open" : "panel-right-open", { size: 16 }));
    stripEl.appendChild(expandBtn);

    let searchBtn = null;
    if (searchInput) {
      searchBtn = doc.createElement("button");
      searchBtn.type = "button";
      searchBtn.setAttribute("data-m-dock-btn", "");
      searchBtn.setAttribute("data-m-dock-search", "");
      searchBtn.setAttribute("aria-label", `Search ${config.label}`);
      searchBtn.title = `Search ${config.label}`;
      searchBtn.appendChild(buildIconSvg(doc, "search", { size: 16 }));
      stripEl.appendChild(searchBtn);
    }

    const labelBtn = doc.createElement("button");
    labelBtn.type = "button";
    labelBtn.setAttribute("data-m-dock-strip-label", "");
    labelBtn.title = config.label;
    labelBtn.textContent = config.label;
    stripEl.appendChild(labelBtn);

    // Mobile overlay scrim.
    const scrimEl = doc.createElement("div");
    scrimEl.setAttribute("data-m-dock-scrim", "");
    scrimEl.hidden = true;

    // Expanded panel.
    const panelEl = doc.createElement("aside");
    panelEl.setAttribute("data-m-dock-panel", "");
    panelEl.setAttribute("aria-label", config.label);

    const headEl = doc.createElement("div");
    headEl.setAttribute("data-m-dock-head", "");

    const headerSlot = doc.createElement("div");
    headerSlot.setAttribute("data-m-dock-header-slot", "");

    const collapseBtn = doc.createElement("button");
    collapseBtn.type = "button";
    collapseBtn.setAttribute("data-m-dock-btn", "");
    collapseBtn.setAttribute("data-m-dock-collapse", "");
    collapseBtn.setAttribute("aria-label", `Collapse ${config.label}`);
    collapseBtn.title = `Collapse ${config.label}`;
    collapseBtn.appendChild(buildIconSvg(doc, side === "left" ? "panel-left-close" : "panel-right-close", { size: 15 }));

    if (side === "left") {
      headEl.appendChild(headerSlot);
      headEl.appendChild(collapseBtn);
    } else {
      headEl.appendChild(collapseBtn);
      headEl.appendChild(headerSlot);
    }

    const bodyEl = doc.createElement("div");
    bodyEl.setAttribute("data-m-dock-body", "");

    const snapEl = doc.createElement("div");
    snapEl.setAttribute("data-m-dock-snap", "");
    snapEl.textContent = "Release to collapse";
    snapEl.hidden = true;

    panelEl.appendChild(headEl);
    panelEl.appendChild(bodyEl);
    panelEl.appendChild(snapEl);

    // Zero-width resize wrapper (GPU preview on drag).
    const resizeWrap = doc.createElement("div");
    resizeWrap.setAttribute("data-m-dock-resizer-wrap", "");
    const dragPreviewEl = doc.createElement("div");
    dragPreviewEl.setAttribute("data-m-dock-preview", "");
    dragPreviewEl.setAttribute("aria-hidden", "true");
    const resizeHandle = doc.createElement("div");
    resizeHandle.className = "m-splitter-h";
    resizeHandle.setAttribute("data-m-dock-resizer", "");
    resizeHandle.setAttribute("role", "separator");
    resizeHandle.setAttribute("tabindex", "0");
    resizeHandle.setAttribute("aria-orientation", "vertical");
    resizeHandle.setAttribute("aria-label", `Resize ${config.label}`);
    resizeHandle.setAttribute("aria-valuemin", String(limits.snap));
    resizeHandle.setAttribute("aria-valuemax", String(limits.max));
    resizeWrap.appendChild(dragPreviewEl);
    resizeWrap.appendChild(resizeHandle);

    // Main workspace container beside the dock.
    const mainEl = doc.createElement("div");
    mainEl.setAttribute("data-m-dock-main", "");

    if (side === "left") {
      root.appendChild(stripEl);
      root.appendChild(panelEl);
      root.appendChild(resizeWrap);
      root.appendChild(scrimEl);
      root.appendChild(mainEl);
    } else {
      root.appendChild(mainEl);
      root.appendChild(scrimEl);
      root.appendChild(resizeWrap);
      root.appendChild(panelEl);
      root.appendChild(stripEl);
    }
    container.appendChild(root);

    function syncVisuals() {
      const { collapsed, width } = state;
      const keepStrip = isCompact;
      const widePull = Boolean(pulling && !keepStrip);
      const isOverlay = (collapsed && (peeking || (Boolean(pulling) && !widePull)) && !dragging) || (isCompact && !collapsed);
      const showStrip = (collapsed || keepStrip || widePull) && !dragging;
      // On compact phone keep panel mounted off-screen (inert + translate3d) for
      // zero-jank first-frame swipes and accurate touch-target measurement.
      const showPanel = isCompact || !collapsed || dragging || peeking || Boolean(pulling);
      const showResizer = (!collapsed || dragging) && !isCompact;

      root.setAttribute("data-collapsed", String(collapsed));
      root.setAttribute("data-compact", String(isCompact));
      root.setAttribute("data-mobile", String(isMobile));
      if (dragging) root.setAttribute("data-dragging", "true");
      else root.removeAttribute("data-dragging");
      if (pulling) root.setAttribute("data-swiping", "true");
      else root.removeAttribute("data-swiping");

      stripEl.hidden = !showStrip;
      panelEl.hidden = !showPanel;
      resizeWrap.hidden = !showResizer;
      snapEl.hidden = !(dragging && snapCollapse);

      if (isOverlay) panelEl.setAttribute("data-overlay", "true");
      else panelEl.removeAttribute("data-overlay");

      if (peeking && collapsed) panelEl.setAttribute("data-peeking", "true");
      else panelEl.removeAttribute("data-peeking");

      resizeHandle.setAttribute("aria-valuenow", String(width));

      // Clear pull styles when idle.
      if (!pulling) {
        stripEl.style.cssText = "";
        panelEl.style.transition = "";
        panelEl.style.willChange = "";
        panelEl.style.marginLeft = "";
        panelEl.style.marginRight = "";
        panelEl.style.clipPath = dragging ? panelEl.style.clipPath : "";
        panelEl.style.position = "";
        panelEl.style.zIndex = "";
        panelEl.style.width = isCompact ? "" : `${width}px`;
        if (isCompact) {
          panelEl.inert = collapsed;
          panelEl.setAttribute("aria-hidden", String(collapsed));
          panelEl.style.pointerEvents = collapsed ? "none" : "";
          panelEl.style.transform = panelTransformForSide(side, "open", 0, collapsed ? "closed" : "open");
        } else {
          panelEl.inert = false;
          panelEl.removeAttribute("aria-hidden");
          panelEl.style.pointerEvents = "";
          panelEl.style.transform = "";
        }
        scrimEl.hidden = !(isCompact && !collapsed);
        scrimEl.style.opacity = isCompact && !collapsed ? "1" : "0";
        scrimEl.style.transition = "";
        return;
      }

      panelEl.inert = false;
      panelEl.removeAttribute("aria-hidden");
      panelEl.style.pointerEvents = "";

      if (widePull) {
        const mirroredDx = side === "left" ? pulling.dx : -pulling.dx;
        const reveal = pushReveal(pulling.mode, mirroredDx, { strip: DOCK_STRIP, panel: width, settle: pulling.settle });
        const styles = pushStyles(reveal, side, DOCK_STRIP, pulling.settle ? SETTLE_MS : 0);
        stripEl.style.cssText = styles.strip;
        panelEl.style.cssText = `width: ${width}px; ${styles.panel}`;
        scrimEl.hidden = true;
      } else {
        // Compact phone overlay with GPU translate3d + scrim progress.
        stripEl.style.cssText = "";
        panelEl.style.width = "";
        panelEl.style.willChange = "transform";
        panelEl.style.transform = panelTransformForSide(side, pulling.mode, pulling.dx, pulling.settle);
        panelEl.style.transition = pulling.settle ? `transform ${SETTLE_MS}ms ease-out` : "";
        const pw = pulling.panelWidth || 320;
        const mirroredDx = side === "left" ? pulling.dx : -pulling.dx;
        let progress = 0;
        if (pulling.settle === "open") progress = 1;
        else if (pulling.settle === "closed") progress = 0;
        else if (pulling.mode === "open") progress = Math.max(0, Math.min(1, mirroredDx / pw));
        else progress = Math.max(0, Math.min(1, (pw + mirroredDx) / pw));
        scrimEl.hidden = false;
        scrimEl.style.opacity = String(progress);
        scrimEl.style.transition = pulling.settle ? `opacity ${SETTLE_MS}ms ease-out` : "";
      }
    }

    function updateState(patch, { notify = true, writeStore = true } = {}) {
      const next = {
        width: patch.width !== undefined ? Math.min(limits.max, Math.max(limits.snap, Math.round(patch.width))) : state.width,
        collapsed: patch.collapsed !== undefined ? Boolean(patch.collapsed) : state.collapsed,
      };
      const changed = next.width !== state.width || next.collapsed !== state.collapsed;
      state = next;
      syncVisuals();
      if (changed && writeStore && store) {
        writingStore = true;
        try {
          store.set({ width: state.width, collapsed: state.collapsed });
        } finally {
          writingStore = false;
        }
      }
      if (changed && notify) onChange?.({ collapsed: state.collapsed, width: state.width });
    }

    function expand(options) {
      if (destroyed) return;
      clearTimer(peekTimer);
      peeking = false;
      updateState({ collapsed: false });
      if (options?.focus_search && searchInput) {
        raf(() => {
          if (!destroyed) searchInput()?.focus?.();
        });
      }
    }

    function collapse() {
      if (destroyed) return;
      clearTimer(peekTimer);
      peeking = false;
      updateState({ collapsed: true });
    }

    function toggle() {
      if (destroyed) return;
      clearTimer(peekTimer);
      peeking = false;
      updateState(toggleDock(state));
    }

    // ---- Edge-swipe pull (phone overlay & wide-touch push) ----

    function flushPull() {
      pullFrame = 0;
      if (!pendingPull || pulling?.settle) return;
      pulling = pendingPull;
      pendingPull = null;
      syncVisuals();
    }

    function pullMove(gesture) {
      if (destroyed || !isMobile || dragging || pulling?.settle) return false;
      const mirrored = mirrorGestureForSide(side, gesture);
      const mode = pulling?.mode ?? pendingPull?.mode ?? pullMode(mirrored, state.collapsed);
      if (!mode) return false;
      clearTimer(peekTimer);
      peeking = false;
      if (!pulling) {
        // Measure panel/root width ONCE when the pull begins (zero reads per frame).
        const panelWidth = root.getBoundingClientRect?.().width || state.width || 320;
        pulling = { mode, dx: gesture.dx, settle: null, panelWidth };
        syncVisuals();
        return true;
      }
      pendingPull = { mode, dx: gesture.dx, settle: null, panelWidth: pulling.panelWidth };
      if (!pullFrame) pullFrame = raf(flushPull);
      return true;
    }

    function pullEnd(gesture) {
      if (pullFrame) {
        caf(pullFrame);
        pullFrame = 0;
      }
      if (pendingPull) {
        pulling = pendingPull;
        pendingPull = null;
      }
      if (!pulling || pulling.settle) return;
      const { mode } = pulling;
      const mirrored = mirrorGestureForSide(side, gesture);
      const commits = pullCommits(mode, mirrored);
      const settle = (mode === "open") === commits ? "open" : "closed";
      pulling = { ...pulling, settle };
      syncVisuals();
      clearTimer(settleTimer);
      settleTimer = setTimer(() => {
        if (destroyed) return;
        const shouldOpen = settle === "open";
        pulling = null;
        if (shouldOpen && state.collapsed) updateState({ collapsed: false });
        else if (!shouldOpen && !state.collapsed) updateState({ collapsed: true });
        else syncVisuals();
      }, SETTLE_MS);
    }

    function pullCancel() {
      if (pullFrame) {
        caf(pullFrame);
        pullFrame = 0;
      }
      pendingPull = null;
      if (pulling && !pulling.settle) {
        pulling = null;
        syncVisuals();
      }
    }

    const pull_handoff = Object.freeze({
      side,
      move: pullMove,
      end: pullEnd,
      cancel: pullCancel,
    });

    // Touch listeners on root: passive touchstart/touchend/touchcancel, active touchmove only while dragging.
    let activeTouch = null;
    let moveAttached = false;
    const passive = { passive: true };
    const active = { passive: false };

    function detachActiveTouch() {
      if (!moveAttached) return;
      moveAttached = false;
      root.removeEventListener("touchmove", onTouchMove, active);
      root.removeEventListener("touchend", onTouchEnd, passive);
      root.removeEventListener("touchcancel", onTouchCancel, passive);
    }

    function onTouchStart(event) {
      activeTouch = null;
      if (destroyed || !isMobile || event.touches.length !== 1 || pulling) {
        detachActiveTouch();
        return;
      }
      const target = event.target;
      const fromStrip = state.collapsed && stripEl.contains(target);
      const fromPanel = !state.collapsed && panelEl.contains(target);
      if (!fromStrip && !fromPanel) return;
      const { clientX: x, clientY: y } = event.touches[0];
      activeTouch = beginPager({ x, y, time: now() });
      if (!moveAttached) {
        moveAttached = true;
        root.addEventListener("touchmove", onTouchMove, active);
        root.addEventListener("touchend", onTouchEnd, passive);
        root.addEventListener("touchcancel", onTouchCancel, passive);
      }
    }

    function onTouchMove(event) {
      if (!activeTouch || event.touches.length !== 1) return;
      const { clientX: x, clientY: y } = event.touches[0];
      const step = movePager(activeTouch, { x, y, time: now() });
      activeTouch = step.gesture;
      if (activeTouch.axis === "y") {
        activeTouch = null;
        detachActiveTouch();
        return;
      }
      if (!step.preventDefault) return;
      if (!pullMove(activeTouch)) {
        activeTouch = null;
        detachActiveTouch();
        return;
      }
      if (event.cancelable) event.preventDefault();
    }

    function onTouchEnd() {
      detachActiveTouch();
      if (activeTouch) pullEnd(activeTouch);
      activeTouch = null;
    }

    function onTouchCancel() {
      detachActiveTouch();
      activeTouch = null;
      pullCancel();
    }

    // ---- Desktop drag-to-resize & snap-collapse ----

    function onResizePointerDown(event) {
      if (destroyed || isCompact) return;
      if (event.button !== undefined && event.button !== 0) return;
      if (event.pointerType === "touch") {
        const box = resizeHandle.getBoundingClientRect();
        if (event.clientX < box.left || event.clientX > box.right) return;
      }
      event.preventDefault();
      const startX = event.clientX;
      const startWidth = state.collapsed ? 0 : state.width;
      let currentWidth = startWidth;
      dragging = true;
      snapCollapse = currentWidth < limits.snap;
      resizeHandle.setAttribute("data-dragging", "true");
      resizeHandle.style.willChange = "transform";
      if (state.collapsed) updateState({ collapsed: false }, { notify: false, writeStore: false });
      else syncVisuals();

      const applyVisual = (next) => {
        const deltaWidth = next - startWidth;
        const dx = side === "left" ? deltaWidth : -deltaWidth;
        resizeHandle.style.transform = `translate3d(${dx}px, 0, 0)`;
        const trim = Math.max(0, startWidth - next);
        panelEl.style.clipPath = trim > 0 ? (side === "left" ? `inset(0 ${trim}px 0 0)` : `inset(0 0 0 ${trim}px)`) : "";
        if (deltaWidth > 0) {
          dragPreviewEl.style.display = "block";
          dragPreviewEl.style.transform = `scaleX(${deltaWidth})`;
        } else {
          dragPreviewEl.style.display = "none";
        }
      };

      const clearVisual = () => {
        resizeHandle.removeAttribute("data-dragging");
        resizeHandle.style.willChange = "";
        resizeHandle.style.transform = "";
        panelEl.style.clipPath = "";
        dragPreviewEl.style.display = "none";
        dragPreviewEl.style.transform = "";
      };

      stopResizeDrag?.();
      stopResizeDrag = startResizeDrag({
        axis: "col",
        startX,
        startY: event.clientY,
        win,
        doc,
        raf,
        caf,
        onFrame: (clientX) => {
          const delta = side === "left" ? clientX - startX : startX - clientX;
          const next = dragWidth(startWidth, delta, limits);
          if (next === currentWidth) return;
          currentWidth = next;
          applyVisual(next);
          const nextSnap = next < limits.snap;
          if (nextSnap !== snapCollapse) {
            snapCollapse = nextSnap;
            snapEl.hidden = !snapCollapse;
          }
        },
        onEnd: (clientX) => {
          stopResizeDrag = null;
          const delta = side === "left" ? clientX - startX : startX - clientX;
          currentWidth = dragWidth(startWidth, delta, limits);
          clearVisual();
          dragging = false;
          snapCollapse = false;
          const settled = settleDrag(currentWidth, state.width, limits);
          updateState(settled);
        },
      });
    }

    function onResizeKeyDown(event) {
      if (destroyed || isCompact) return;
      const step = event.shiftKey ? 64 : 16;
      const shrinkKey = side === "left" ? "ArrowLeft" : "ArrowRight";
      const growKey = side === "left" ? "ArrowRight" : "ArrowLeft";
      if (event.key === shrinkKey) {
        event.preventDefault();
        const next = dragWidth(state.width, -step, limits);
        updateState(settleDrag(next, state.width, limits));
      } else if (event.key === growKey) {
        event.preventDefault();
        const next = dragWidth(state.width, step, limits);
        updateState(settleDrag(next, state.width, limits));
      } else if (event.key === "Home") {
        event.preventDefault();
        collapse();
      } else if (event.key === "End") {
        event.preventDefault();
        updateState({ collapsed: false, width: limits.max });
      }
    }

    // ---- Interactions: strip click, peek, close_on_pick, scrim ----

    const onExpandClick = (e) => {
      e.stopPropagation();
      expand();
    };
    const onSearchClick = (e) => {
      e.stopPropagation();
      expand({ focus_search: true });
    };
    const onCollapseClick = () => collapse();
    const onStripClick = (event) => {
      if (event.target.closest?.("button, a, input, [role='button']")) return;
      expand();
    };
    const onPanelClick = (event) => {
      if (!closeOnPick || !isCompact || event.shiftKey || event.metaKey || event.ctrlKey) return;
      if (event.target.closest?.("[data-dock-pick]")) collapse();
    };
    const onScrimClick = () => collapse();

    const setPeek = (on, delay) => {
      if (!peekOnHover || isCompact || isMobile) return;
      clearTimer(peekTimer);
      peekTimer = setTimer(() => {
        if (destroyed) return;
        peeking = on;
        syncVisuals();
      }, delay);
    };
    const onStripEnter = () => setPeek(true, PEEK_OPEN_MS);
    const onStripLeave = () => setPeek(false, PEEK_CLOSE_MS);
    const onPanelEnter = () => clearTimer(peekTimer);
    const onPanelLeave = () => {
      if (state.collapsed) setPeek(false, PEEK_CLOSE_MS);
    };

    expandBtn.addEventListener("click", onExpandClick);
    labelBtn.addEventListener("click", onExpandClick);
    searchBtn?.addEventListener("click", onSearchClick);
    collapseBtn.addEventListener("click", onCollapseClick);
    stripEl.addEventListener("click", onStripClick);
    stripEl.addEventListener("mouseenter", onStripEnter);
    stripEl.addEventListener("mouseleave", onStripLeave);
    panelEl.addEventListener("mouseenter", onPanelEnter);
    panelEl.addEventListener("mouseleave", onPanelLeave);
    panelEl.addEventListener("click", onPanelClick);
    scrimEl.addEventListener("click", onScrimClick);
    resizeHandle.addEventListener("pointerdown", onResizePointerDown);
    resizeHandle.addEventListener("keydown", onResizeKeyDown);
    root.addEventListener("touchstart", onTouchStart, passive);

    // Sync theme (compact & mobile).
    const applyTheme = (theme) => {
      isCompact = Boolean(theme?.compact);
      isMobile = Boolean(theme?.mobile || isCompact);
      if (isMobile && !explicitCollapsed && !autoCollapsedOnce) {
        autoCollapsedOnce = true;
        updateState({ collapsed: true }, { notify: false, writeStore: false });
        return;
      }
      if (isCompact) peeking = false;
      syncVisuals();
    };
    const stopTheme = typeof win.marasi?.ui?.on_theme === "function" ? win.marasi.ui.on_theme(applyTheme) : null;

    // Sync store.
    const stopStore = store
      ? store.subscribe((value) => {
          if (destroyed || writingStore || !value || typeof value !== "object") return;
          const patch = {};
          if (typeof value.width === "number" && Number.isFinite(value.width)) patch.width = value.width;
          if (typeof value.collapsed === "boolean") patch.collapsed = value.collapsed;
          if (Object.keys(patch).length) updateState(patch, { notify: false, writeStore: false });
        })
      : null;

    // Android Back closes open overlay dock on phone.
    const stopBack =
      closeOnBack && typeof win.marasi?.ui?.on_back === "function"
        ? win.marasi.ui.on_back(() => {
            if (!isCompact || state.collapsed) return false;
            collapse();
            return true;
          })
        : null;

    syncVisuals();

    return Object.freeze({
      get body() {
        return bodyEl;
      },
      get header_slot() {
        return headerSlot;
      },
      get main() {
        return mainEl;
      },
      get pull_handoff() {
        return pull_handoff;
      },
      get state() {
        return Object.freeze({ collapsed: state.collapsed, width: state.width });
      },
      expand,
      collapse,
      toggle,
      destroy() {
        if (destroyed) return;
        destroyed = true;
        clearTimer(peekTimer);
        clearTimer(settleTimer);
        if (pullFrame) caf(pullFrame);
        stopResizeDrag?.();
        detachActiveTouch();
        stopTheme?.();
        stopStore?.();
        stopBack?.();
        expandBtn.removeEventListener("click", onExpandClick);
        labelBtn.removeEventListener("click", onExpandClick);
        searchBtn?.removeEventListener("click", onSearchClick);
        collapseBtn.removeEventListener("click", onCollapseClick);
        stripEl.removeEventListener("click", onStripClick);
        stripEl.removeEventListener("mouseenter", onStripEnter);
        stripEl.removeEventListener("mouseleave", onStripLeave);
        panelEl.removeEventListener("mouseenter", onPanelEnter);
        panelEl.removeEventListener("mouseleave", onPanelLeave);
        panelEl.removeEventListener("click", onPanelClick);
        scrimEl.removeEventListener("click", onScrimClick);
        resizeHandle.removeEventListener("pointerdown", onResizePointerDown);
        resizeHandle.removeEventListener("keydown", onResizeKeyDown);
        root.removeEventListener("touchstart", onTouchStart, passive);
        root.remove();
      },
    });
  }

  return {
    ui: {
      /** Creates a collapsible side dock matching Marasi App's Dock.svelte. */
      create_dock,
    },
  };
}

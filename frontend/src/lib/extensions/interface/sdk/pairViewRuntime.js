// Full Ledger-style dual-rail pair view (`marasi.ui.create_pair_view`) inside
// the opt-in editor bundle (`sdk/editorBundle.js`):
// - Desktop: slim 32px command strip (with 2px highlight stripe, step, maximise,
//   close, rail toggles) -> 50/50 editors with native 24px header bars -> inline
//   32px <-> 224px left Details & right Actions rails.
// - Wide touch (`mobile && !compact`): editors keep static width; rails stay
//   anchored at 32px while expanded 224px columns slide over via `overlayStyles`
//   (`translate3d`) + scrim.
// - Phone (`compact`): unified `drawerSwipe.js` stage (horizontal carousel +
//   edge-pulled mutually exclusive left/right slide-over panels, `editorSelectionHeld`
//   guard, lazy offscreen pane updates, and Android `on_back` dismissal).
import { overlayStyles, pullCommits, pullMode, pushReveal } from "../../../dock/dockSwipe.js";
import { editorSelectionHeld } from "../../../editorSelection.js";
import {
  AXIS_LOCK,
  commitsLeft,
  commitsRight,
  EDGE_ZONE,
  setSidebars,
  SWIPE_PANEL_WIDTH,
  toggleLeftSidebar,
  toggleRightSidebar,
} from "../../../ledger/drawerSwipe.js";
import { beginPager, movePager } from "../../../paneSwipe.js";
import { buildIconSvg } from "./parts/icons.js";

const RAIL_COLLAPSED = 32;
const RAIL_EXPANDED = 224;
const SETTLE_MS = 200;
const EASE = "250ms cubic-bezier(0.22, 1, 0.36, 1)";
const utf8Decoder = new TextDecoder("utf-8");

function sdkError(code, message) {
  return Object.assign(new Error(message), { code });
}

function checkContainer(container) {
  if (!container || typeof container !== "object" || container.nodeType !== 1) {
    throw sdkError("invalid_argument", "container must be an HTML element");
  }
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function iconNode(doc, win, name, size = 14) {
  if (typeof win?.marasi?.ui?.icon === "function") {
    try {
      const el = win.marasi.ui.icon(name, { size });
      if (el && el.nodeType === 1) return el;
    } catch {
      // Fallback below.
    }
  }
  return buildIconSvg(doc, name, { size });
}

function decodeBytes(raw) {
  if (typeof raw === "string") return raw;
  if (raw instanceof Uint8Array) return utf8Decoder.decode(raw);
  if (raw instanceof ArrayBuffer) return utf8Decoder.decode(new Uint8Array(raw));
  if (ArrayBuffer.isView(raw)) return utf8Decoder.decode(new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength));
  return "";
}

function checkRail(rail, name) {
  if (rail === undefined || rail === null) return null;
  if (typeof rail !== "object" || Array.isArray(rail)) {
    throw sdkError("invalid_argument", `${name} must be an object`);
  }
  if (typeof rail.label !== "string" || !rail.label.trim()) {
    throw sdkError("invalid_argument", `${name}.label must be a non-empty string`);
  }
  if (rail.actions !== undefined && !Array.isArray(rail.actions)) {
    throw sdkError("invalid_argument", `${name}.actions must be an array`);
  }
  if (rail.on_action !== undefined && typeof rail.on_action !== "function") {
    throw sdkError("invalid_argument", `${name}.on_action must be a function`);
  }
  return {
    label: rail.label,
    expanded: Boolean(rail.expanded),
    store: rail.store ?? null,
    actions: rail.actions ? [...rail.actions] : [],
    on_action: rail.on_action ?? null,
    custom_expanded: Boolean(rail.custom_expanded),
  };
}

function checkCommandStrip(cfg) {
  if (!cfg) return null;
  if (cfg === true) return { title: "", highlight: null, step: null, maximisable: false, on_maximise: null, on_close: null };
  if (typeof cfg !== "object" || Array.isArray(cfg)) {
    throw sdkError("invalid_argument", "command_strip must be a boolean or object");
  }
  return {
    title: typeof cfg.title === "string" ? cfg.title : "",
    highlight: typeof cfg.highlight === "string" ? cfg.highlight : null,
    step: cfg.step && typeof cfg.step === "object" ? cfg.step : null,
    maximisable: Boolean(cfg.maximisable),
    on_maximise: typeof cfg.on_maximise === "function" ? cfg.on_maximise : null,
    on_close: typeof cfg.on_close === "function" ? cfg.on_close : null,
  };
}

function checkExtraPanes(list) {
  if (!list) return [];
  if (!Array.isArray(list)) throw sdkError("invalid_argument", "extra_panes must be an array");
  const seen = new Set(["request", "response"]);
  return list.map((p) => {
    if (!p || typeof p !== "object" || typeof p.id !== "string" || !p.id) {
      throw sdkError("invalid_argument", "each extra pane must have a non-empty id");
    }
    if (seen.has(p.id)) throw sdkError("invalid_argument", `duplicate pane id "${p.id}"`);
    seen.add(p.id);
    const pos = p.position ?? "after";
    if (pos !== "before" && pos !== "after") {
      throw sdkError("invalid_argument", 'extra pane position must be "before" or "after"');
    }
    return { id: p.id, label: typeof p.label === "string" ? p.label : p.id, position: pos };
  });
}

function renderRailActions(doc, win, { collapsedNav, expandedList, actions, onAction, side }) {
  while (collapsedNav.firstChild) collapsedNav.removeChild(collapsedNav.firstChild);
  while (expandedList.firstChild) expandedList.removeChild(expandedList.firstChild);

  let prevGroup = null;
  for (let i = 0; i < actions.length; i++) {
    const action = actions[i];
    if (!action || typeof action !== "object") continue;
    const group = action.group ?? null;

    if (i > 0 && group !== prevGroup) {
      const iconDiv = doc.createElement("div");
      iconDiv.setAttribute("data-m-pv-rail-divider", "");
      iconDiv.setAttribute("aria-hidden", "true");
      collapsedNav.appendChild(iconDiv);

      const rowDiv = doc.createElement("div");
      rowDiv.setAttribute("data-m-pv-row-divider", "");
      rowDiv.setAttribute("aria-hidden", "true");
      expandedList.appendChild(rowDiv);
    }
    if (group && group !== prevGroup) {
      const groupHeading = doc.createElement("div");
      groupHeading.setAttribute("data-m-pv-rail-group", "");
      groupHeading.textContent = group;
      expandedList.appendChild(groupHeading);
    }
    prevGroup = group;

    // Collapsed 32px icon button.
    const iconBtn = doc.createElement("button");
    iconBtn.type = "button";
    iconBtn.setAttribute("data-m-pv-rail-btn", "");
    iconBtn.setAttribute("data-action-id", String(action.id));
    iconBtn.setAttribute("aria-label", String(action.label ?? action.id));
    iconBtn.title = action.shortcut ? `${action.label} (${action.shortcut})` : String(action.label ?? action.id);
    if (action.active) iconBtn.setAttribute("aria-pressed", "true");
    if (action.tone === "danger") iconBtn.setAttribute("data-tone", "danger");
    iconBtn.disabled = Boolean(action.disabled);
    iconBtn.appendChild(iconNode(doc, win, action.icon, 14));
    if (action.badge_dot) {
      const dot = doc.createElement("span");
      dot.setAttribute("data-m-pv-rail-dot", "");
      dot.style.background = action.badge_dot;
      iconBtn.appendChild(dot);
    }
    iconBtn.addEventListener("click", () => {
      if (!action.disabled) onAction?.(action.id, side);
    });
    collapsedNav.appendChild(iconBtn);

    // Expanded 224px labeled row with optional shortcut badge.
    const rowBtn = doc.createElement("button");
    rowBtn.type = "button";
    rowBtn.setAttribute("data-m-pv-rail-row", "");
    rowBtn.setAttribute("data-action-id", String(action.id));
    if (action.active) rowBtn.setAttribute("aria-pressed", "true");
    if (action.tone === "danger") rowBtn.setAttribute("data-tone", "danger");
    rowBtn.disabled = Boolean(action.disabled);

    const rowIcon = doc.createElement("span");
    rowIcon.setAttribute("data-m-pv-row-icon", "");
    rowIcon.appendChild(iconNode(doc, win, action.icon, 13));
    rowBtn.appendChild(rowIcon);

    const rowLabel = doc.createElement("span");
    rowLabel.setAttribute("data-m-pv-row-label", "");
    rowLabel.textContent = String(action.label ?? action.id);
    rowBtn.appendChild(rowLabel);

    if (action.badge_dot) {
      const dot = doc.createElement("span");
      dot.setAttribute("data-m-pv-row-dot", "");
      dot.style.background = action.badge_dot;
      rowBtn.appendChild(dot);
    }
    if (action.shortcut) {
      const kbd = doc.createElement("span");
      kbd.className = "m-kbd";
      kbd.setAttribute("data-m-pv-row-kbd", "");
      kbd.textContent = action.shortcut;
      rowBtn.appendChild(kbd);
    }
    rowBtn.addEventListener("click", () => {
      if (!action.disabled) onAction?.(action.id, side);
    });
    expandedList.appendChild(rowBtn);
  }
}

export function createPairViewRuntime(container, config = {}, { create_editor, win, bridge = {} }) {
  checkContainer(container);
  if (config !== undefined && (typeof config !== "object" || config === null || Array.isArray(config))) {
    throw sdkError("invalid_argument", "config must be an object");
  }

  const doc = container.ownerDocument ?? win.document;
  const raf = win.requestAnimationFrame?.bind(win) ?? requestAnimationFrame;
  const caf = win.cancelAnimationFrame?.bind(win) ?? cancelAnimationFrame;
  const setTimer = win.setTimeout?.bind(win) ?? setTimeout;
  const clearTimer = win.clearTimeout?.bind(win) ?? clearTimeout;
  const now = () => win.performance?.now?.() ?? Date.now();

  const cmdCfg = checkCommandStrip(config.command_strip);
  const leftCfg = checkRail(config.left_rail, "left_rail");
  const rightCfg = checkRail(config.right_rail, "right_rail");
  const extraPanes = checkExtraPanes(config.extra_panes);
  const readonly = config.readonly !== undefined ? Boolean(config.readonly) : true;
  const syncPrefs = config.sync_prefs !== undefined ? Boolean(config.sync_prefs) : true;
  const controls = config.controls ?? { prettify: true, wrap: true, search: true, copy: true };
  const onChange = config.on_change;
  const onPaneChange = config.on_pane_change;
  if (onChange !== undefined && typeof onChange !== "function") {
    throw sdkError("invalid_argument", "on_change must be a function");
  }
  if (onPaneChange !== undefined && typeof onPaneChange !== "function") {
    throw sdkError("invalid_argument", "on_pane_change must be a function");
  }

  // Ordered list of all panes for phone carousel: before + request + response + after.
  const beforePanes = extraPanes.filter((p) => p.position === "before");
  const afterPanes = extraPanes.filter((p) => p.position === "after");
  const allPanes = [
    ...beforePanes.map((p) => ({ id: p.id, label: p.label, kind: "extra" })),
    { id: "request", label: config.value?.request_title || "Request", kind: "request" },
    { id: "response", label: config.value?.response_title || "Response", kind: "response" },
    ...afterPanes.map((p) => ({ id: p.id, label: p.label, kind: "extra" })),
  ];

  const getTheme = () => bridge.theme?.() ?? win.marasi?.ui?.theme ?? { compact: false, mobile: false, highlights: {} };
  let isCompact = Boolean(getTheme().compact);
  let isMobile = Boolean(getTheme().mobile || isCompact);
  let isWideTouch = isMobile && !isCompact;

  let leftExpanded = leftCfg ? leftCfg.expanded : false;
  let rightExpanded = rightCfg ? rightCfg.expanded : false;
  if (isCompact || isWideTouch) {
    const norm = setSidebars({}, { leftOpen: leftExpanded, rightOpen: rightExpanded });
    leftExpanded = norm.leftOpen;
    rightExpanded = norm.rightOpen;
  }

  let activePaneId = "request";
  let desktopRightPaneId = "response";
  let maximised = false;
  let destroyed = false;
  let loadSeq = 0;

  // Pending lazy updates for offscreen mobile panes (Performance Invariant #8).
  const pendingPair = { request: null, response: null };

  // ---- Build DOM skeleton ----
  const root = doc.createElement("div");
  root.setAttribute("data-m-pair-view", "");

  // Top 2px highlight stripe.
  const stripeEl = doc.createElement("div");
  stripeEl.setAttribute("data-m-pv-stripe", "");
  stripeEl.hidden = !cmdCfg?.highlight;
  if (cmdCfg?.highlight) stripeEl.style.background = cmdCfg.highlight;
  root.appendChild(stripeEl);

  // Command strip.
  let commandSlot = null;
  let titleEl = null;
  let leftCornerBtn = null;
  let rightCornerBtn = null;
  let maxBtn = null;

  function updateCornerIcon(btn, side, expanded) {
    if (!btn) return;
    while (btn.firstChild) btn.removeChild(btn.firstChild);
    const iconName =
      side === "left"
        ? expanded
          ? "panel-left-close"
          : "panel-left-open"
        : expanded
          ? "panel-right-close"
          : "panel-right-open";
    btn.appendChild(iconNode(doc, win, iconName, 14));
    btn.setAttribute("aria-pressed", String(expanded));
  }

  if (cmdCfg) {
    const header = doc.createElement("header");
    header.setAttribute("data-m-pv-command", "");

    if (leftCfg) {
      leftCornerBtn = doc.createElement("button");
      leftCornerBtn.type = "button";
      leftCornerBtn.setAttribute("data-m-pv-corner", "left");
      leftCornerBtn.setAttribute("aria-label", `Toggle ${leftCfg.label}`);
      leftCornerBtn.title = leftCfg.label;
      leftCornerBtn.addEventListener("click", () => toggleRail("left"));
      header.appendChild(leftCornerBtn);
    }

    titleEl = doc.createElement("span");
    titleEl.setAttribute("data-m-pv-title", "");
    titleEl.textContent = cmdCfg.title;
    header.appendChild(titleEl);

    commandSlot = doc.createElement("div");
    commandSlot.setAttribute("data-m-pv-command-slot", "");
    header.appendChild(commandSlot);

    const winControls = doc.createElement("div");
    winControls.setAttribute("data-m-pv-controls", "");

    if (cmdCfg.step) {
      const prevBtn = doc.createElement("button");
      prevBtn.type = "button";
      prevBtn.setAttribute("data-m-pv-win-btn", "prev");
      prevBtn.setAttribute("aria-label", "Previous pair");
      prevBtn.title = "Previous";
      prevBtn.disabled = cmdCfg.step.can_prev === false;
      prevBtn.appendChild(iconNode(doc, win, "chevron-up", 14));
      prevBtn.addEventListener("click", () => cmdCfg.step.on_step?.(-1));
      winControls.appendChild(prevBtn);

      const nextBtn = doc.createElement("button");
      nextBtn.type = "button";
      nextBtn.setAttribute("data-m-pv-win-btn", "next");
      nextBtn.setAttribute("aria-label", "Next pair");
      nextBtn.title = "Next";
      nextBtn.disabled = cmdCfg.step.can_next === false;
      nextBtn.appendChild(iconNode(doc, win, "chevron-down", 14));
      nextBtn.addEventListener("click", () => cmdCfg.step.on_step?.(1));
      winControls.appendChild(nextBtn);
    }

    if (cmdCfg.maximisable) {
      maxBtn = doc.createElement("button");
      maxBtn.type = "button";
      maxBtn.setAttribute("data-m-pv-win-btn", "maximise");
      maxBtn.setAttribute("aria-label", "Maximise");
      maxBtn.setAttribute("aria-pressed", "false");
      maxBtn.title = "Maximise";
      maxBtn.appendChild(iconNode(doc, win, "maximize", 13));
      maxBtn.addEventListener("click", () => {
        maximised = !maximised;
        maxBtn.setAttribute("aria-pressed", String(maximised));
        maxBtn.setAttribute("aria-label", maximised ? "Restore" : "Maximise");
        while (maxBtn.firstChild) maxBtn.removeChild(maxBtn.firstChild);
        maxBtn.appendChild(iconNode(doc, win, maximised ? "minimize" : "maximize", 13));
        cmdCfg.on_maximise?.(maximised);
      });
      winControls.appendChild(maxBtn);
    }

    if (cmdCfg.on_close) {
      const closeBtn = doc.createElement("button");
      closeBtn.type = "button";
      closeBtn.setAttribute("data-m-pv-win-btn", "close");
      closeBtn.setAttribute("aria-label", "Close");
      closeBtn.title = "Close";
      closeBtn.appendChild(iconNode(doc, win, "x", 14));
      closeBtn.addEventListener("click", () => cmdCfg.on_close?.());
      winControls.appendChild(closeBtn);
    }

    if (winControls.children.length) header.appendChild(winControls);

    if (rightCfg) {
      rightCornerBtn = doc.createElement("button");
      rightCornerBtn.type = "button";
      rightCornerBtn.setAttribute("data-m-pv-corner", "right");
      rightCornerBtn.setAttribute("aria-label", `Toggle ${rightCfg.label}`);
      rightCornerBtn.title = rightCfg.label;
      rightCornerBtn.addEventListener("click", () => toggleRail("right"));
      header.appendChild(rightCornerBtn);
    }

    root.appendChild(header);
  }

  // Mobile pane tab bar (visible only when `compact`).
  const mobileTabBar = doc.createElement("div");
  mobileTabBar.setAttribute("data-m-pv-mobile-tabs", "");
  mobileTabBar.setAttribute("role", "tablist");
  mobileTabBar.setAttribute("aria-label", "Pair panes");
  const mobileTabBtns = new Map();
  for (let i = 0; i < allPanes.length; i++) {
    const p = allPanes[i];
    const btn = doc.createElement("button");
    btn.type = "button";
    btn.setAttribute("role", "tab");
    btn.setAttribute("data-pane-id", p.id);
    btn.textContent = p.label;
    btn.addEventListener("click", () => selectPaneById(p.id, { notify: true }));
    btn.addEventListener("keydown", (event) => {
      let next = null;
      if (event.key === "ArrowRight") next = (i + 1) % allPanes.length;
      else if (event.key === "ArrowLeft") next = (i - 1 + allPanes.length) % allPanes.length;
      else if (event.key === "Home") next = 0;
      else if (event.key === "End") next = allPanes.length - 1;
      if (next === null) return;
      event.preventDefault();
      selectPaneById(allPanes[next].id, { notify: true });
      mobileTabBtns.get(allPanes[next].id)?.focus?.();
    });
    mobileTabBar.appendChild(btn);
    mobileTabBtns.set(p.id, btn);
  }
  root.appendChild(mobileTabBar);

  // Main body stage holding rails + center editors/carousel + overlay scrim.
  const stageEl = doc.createElement("div");
  stageEl.setAttribute("data-m-pv-stage", "");
  root.appendChild(stageEl);

  // Helper to build a left or right rail (collapsed 32px icon bar + 224px expanded column).
  function createRailUi(side, cfg) {
    if (!cfg) return null;
    const collapsedNav = doc.createElement("nav");
    collapsedNav.setAttribute("data-m-pv-rail", side);
    collapsedNav.setAttribute("aria-label", cfg.label);

    const expandedAside = doc.createElement("aside");
    expandedAside.setAttribute("data-m-pv-column", side);
    expandedAside.setAttribute("aria-label", cfg.label);

    const colHead = doc.createElement("div");
    colHead.setAttribute("data-m-pv-column-head", "");
    const colTitle = doc.createElement("span");
    colTitle.setAttribute("data-m-pv-column-title", "");
    colTitle.textContent = cfg.label;
    colHead.appendChild(colTitle);
    expandedAside.appendChild(colHead);

    const actionsList = doc.createElement("div");
    actionsList.setAttribute("data-m-pv-rail-list", "");
    expandedAside.appendChild(actionsList);

    const body = doc.createElement("div");
    body.setAttribute("data-m-pv-rail-body", side);
    expandedAside.appendChild(body);

    const onAction = (actionId) => {
      if (isCompact || isWideTouch) setRailExpanded(side, false);
      cfg.on_action?.(actionId);
    };

    renderRailActions(doc, win, {
      collapsedNav,
      expandedList: actionsList,
      actions: cfg.actions,
      onAction,
      side,
    });

    return {
      cfg,
      collapsedNav,
      expandedAside,
      actionsList,
      body,
      setActions(nextActions) {
        if (!Array.isArray(nextActions)) {
          throw sdkError("invalid_argument", "actions must be an array");
        }
        cfg.actions = [...nextActions];
        renderRailActions(doc, win, {
          collapsedNav,
          expandedList: actionsList,
          actions: cfg.actions,
          onAction,
          side,
        });
      },
    };
  }

  const leftRail = createRailUi("left", leftCfg);
  const rightRail = createRailUi("right", rightCfg);

  // Scrim for wide-touch & phone overlay rails.
  const scrimEl = doc.createElement("div");
  scrimEl.setAttribute("data-m-pv-scrim", "");
  scrimEl.addEventListener("click", () => closeBothRails());

  // Center workspace track (desktop: 50/50 split; compact: horizontal carousel track).
  const centerEl = doc.createElement("div");
  centerEl.setAttribute("data-m-pv-center", "");

  const trackEl = doc.createElement("div");
  trackEl.setAttribute("data-m-pv-track", "");
  centerEl.appendChild(trackEl);

  // Pane elements in order matching `allPanes`.
  const extraPaneEls = new Map();
  const paneWrappers = new Map();

  const requestPaneEl = doc.createElement("div");
  requestPaneEl.setAttribute("data-m-pv-pane", "request");
  requestPaneEl.setAttribute("data-pane-id", "request");

  const responsePaneEl = doc.createElement("div");
  responsePaneEl.setAttribute("data-m-pv-pane", "response");
  responsePaneEl.setAttribute("data-pane-id", "response");

  // Desktop right-side pane switcher when extra_panes exist.
  let desktopRightSwitcher = null;
  const desktopRightTabBtns = new Map();
  if (extraPanes.length > 0) {
    desktopRightSwitcher = doc.createElement("div");
    desktopRightSwitcher.setAttribute("data-m-pv-right-tabs", "");
    desktopRightSwitcher.setAttribute("role", "tablist");
    desktopRightSwitcher.setAttribute("aria-label", "Secondary panes");
    const rightTabDefs = [
      { id: "response", label: config.value?.response_title || "Response" },
      ...extraPanes.map((p) => ({ id: p.id, label: p.label })),
    ];
    for (let i = 0; i < rightTabDefs.length; i++) {
      const def = rightTabDefs[i];
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.setAttribute("role", "tab");
      btn.setAttribute("data-pane-id", def.id);
      btn.textContent = def.label;
      btn.addEventListener("click", () => selectPaneById(def.id, { notify: true }));
      btn.addEventListener("keydown", (event) => {
        let next = null;
        if (event.key === "ArrowRight") next = (i + 1) % rightTabDefs.length;
        else if (event.key === "ArrowLeft") next = (i - 1 + rightTabDefs.length) % rightTabDefs.length;
        else if (event.key === "Home") next = 0;
        else if (event.key === "End") next = rightTabDefs.length - 1;
        if (next === null) return;
        event.preventDefault();
        selectPaneById(rightTabDefs[next].id, { notify: true });
        desktopRightTabBtns.get(rightTabDefs[next].id)?.focus?.();
      });
      desktopRightSwitcher.appendChild(btn);
      desktopRightTabBtns.set(def.id, btn);
    }
  }

  for (const p of allPanes) {
    if (p.kind === "request") {
      trackEl.appendChild(requestPaneEl);
      paneWrappers.set("request", requestPaneEl);
    } else if (p.kind === "response") {
      trackEl.appendChild(responsePaneEl);
      paneWrappers.set("response", responsePaneEl);
    } else {
      const el = doc.createElement("div");
      el.setAttribute("data-m-pv-pane", "extra");
      el.setAttribute("data-pane-id", p.id);
      extraPaneEls.set(p.id, el);
      paneWrappers.set(p.id, el);
      trackEl.appendChild(el);
    }
  }

  // Assemble stage children: left rail, center, right rail, scrim, overlay columns.
  if (leftRail) {
    stageEl.appendChild(leftRail.collapsedNav);
    stageEl.appendChild(leftRail.expandedAside);
  }
  stageEl.appendChild(centerEl);
  if (rightRail) {
    stageEl.appendChild(rightRail.expandedAside);
    stageEl.appendChild(rightRail.collapsedNav);
  }
  stageEl.appendChild(scrimEl);
  container.appendChild(root);

  // Mount Request & Response upgraded editors with native 24px headers.
  const requestEditor = create_editor(
    requestPaneEl,
    {
      value: config.value?.request ?? "",
      lang: config.value?.request_lang ?? "http-request",
      readonly,
      header: {
        title: config.value?.request_title ?? "Request",
        controls,
        sync_prefs: syncPrefs ? "request" : undefined,
      },
      on_change: onChange ? (val) => onChange("request", val) : undefined,
    },
    bridge,
  );

  let responseTitle = config.value?.response_title ?? "Response";
  const responseEditor = create_editor(
    responsePaneEl,
    {
      value: config.value?.response ?? "",
      lang: config.value?.response_lang ?? "http-response",
      readonly,
      header: {
        title: extraPanes.length > 0 && !isCompact ? "" : responseTitle,
        controls,
        sync_prefs: syncPrefs ? "response" : undefined,
      },
      on_change: onChange ? (val) => onChange("response", val) : undefined,
    },
    bridge,
  );

  // Put desktop right-pane switcher inside response pane's header slot when extra panes exist.
  if (desktopRightSwitcher && responseEditor.header_slot) {
    responseEditor.header_slot.appendChild(desktopRightSwitcher);
  }

  // ---- Layout & state synchronization ----

  let stageWidth = 390;
  let panelWidth = SWIPE_PANEL_WIDTH;
  let rafId = 0;
  let settleTimer = 0;
  let writingLeftStore = false;
  let writingRightStore = false;

  function measureStage() {
    const rect = stageEl.getBoundingClientRect?.();
    const w = rect?.width || stageEl.clientWidth || 390;
    stageWidth = w;
    panelWidth = Math.min(SWIPE_PANEL_WIDTH, Math.round(w * 0.84));
  }

  function flushPendingPane(paneId) {
    if (paneId === "request" && pendingPair.request) {
      const p = pendingPair.request;
      pendingPair.request = null;
      requestEditor.set_value(p.value, { lang: p.lang, reset_scroll: true });
      if (p.title !== undefined) requestEditor.set_title(p.title);
    } else if (paneId === "response" && pendingPair.response) {
      const p = pendingPair.response;
      pendingPair.response = null;
      responseEditor.set_value(p.value, { lang: p.lang, reset_scroll: true });
      if (p.title !== undefined) {
        responseTitle = p.title;
        if (isCompact || extraPanes.length === 0) responseEditor.set_title(p.title);
      }
    }
  }

  function activeIndex() {
    const idx = allPanes.findIndex((p) => p.id === activePaneId);
    return idx >= 0 ? idx : 0;
  }

  function syncLayout({ immediate = false } = {}) {
    isWideTouch = isMobile && !isCompact;
    const mode = isCompact ? "compact" : isWideTouch ? "wide-touch" : "desktop";
    root.setAttribute("data-mode", mode);
    if (isCompact) {
      if (!mobileTabBar.parentElement) root.insertBefore(mobileTabBar, stageEl);
      desktopRightSwitcher?.remove();
      if (extraPanes.length > 0) responseEditor.set_title(responseTitle);
    } else {
      mobileTabBar.remove();
      if (desktopRightSwitcher && responseEditor.header_slot && !desktopRightSwitcher.parentElement) {
        responseEditor.header_slot.appendChild(desktopRightSwitcher);
      }
      if (extraPanes.length > 0) responseEditor.set_title("");
    }

    updateCornerIcon(leftCornerBtn, "left", leftExpanded);
    updateCornerIcon(rightCornerBtn, "right", rightExpanded);

    // Update mobile tabs.
    for (const [id, btn] of mobileTabBtns) {
      const selected = id === activePaneId;
      btn.setAttribute("aria-selected", String(selected));
      btn.tabIndex = selected ? 0 : -1;
    }

    // Update desktop right tabs.
    for (const [id, btn] of desktopRightTabBtns) {
      const selected = id === desktopRightPaneId;
      btn.setAttribute("aria-selected", String(selected));
      btn.tabIndex = selected ? 0 : -1;
    }

    // Update pane visibility and transforms.
    if (isCompact) {
      const idx = activeIndex();
      for (const p of allPanes) {
        const el = paneWrappers.get(p.id);
        if (!el) continue;
        el.hidden = false;
        const isCurrent = p.id === activePaneId;
        el.setAttribute("aria-hidden", String(!isCurrent));
        el.inert = !isCurrent;
      }
      trackEl.style.transition = immediate ? "none" : `transform ${EASE}`;
      trackEl.style.transform = `translate3d(${-idx * 100}%, 0, 0)`;
      trackEl.style.willChange = "";

      const leftX = leftExpanded ? 0 : -panelWidth;
      const rightX = rightExpanded ? 0 : panelWidth;
      const t = immediate ? "none" : `transform ${EASE}`;
      if (leftRail) {
        leftRail.collapsedNav.hidden = true;
        leftRail.expandedAside.hidden = false;
        leftRail.expandedAside.setAttribute("data-overlay", "phone");
        leftRail.expandedAside.inert = !leftExpanded;
        leftRail.expandedAside.setAttribute("aria-hidden", String(!leftExpanded));
        leftRail.expandedAside.style.transition = t;
        leftRail.expandedAside.style.transform = `translate3d(${leftX}px, 0, 0)`;
        leftRail.expandedAside.style.willChange = "";
      }
      if (rightRail) {
        rightRail.collapsedNav.hidden = true;
        rightRail.expandedAside.hidden = false;
        rightRail.expandedAside.setAttribute("data-overlay", "phone");
        rightRail.expandedAside.inert = !rightExpanded;
        rightRail.expandedAside.setAttribute("aria-hidden", String(!rightExpanded));
        rightRail.expandedAside.style.transition = t;
        rightRail.expandedAside.style.transform = `translate3d(${rightX}px, 0, 0)`;
        rightRail.expandedAside.style.willChange = "";
      }
      const scrimOn = leftExpanded || rightExpanded;
      scrimEl.hidden = false;
      scrimEl.setAttribute("data-open", String(scrimOn));
      scrimEl.style.transition = immediate ? "none" : `opacity ${EASE}`;
      scrimEl.style.opacity = scrimOn ? "1" : "0";
      flushPendingPane(activePaneId);
      return;
    }

    // Desktop & wide-touch: 50/50 split; flush any deferred mobile updates immediately.
    flushPendingPane("request");
    flushPendingPane("response");
    trackEl.style.transition = "";
    trackEl.style.transform = "";
    trackEl.style.willChange = "";

    requestPaneEl.hidden = false;
    requestPaneEl.inert = false;
    requestPaneEl.removeAttribute("aria-hidden");

    responsePaneEl.hidden = desktopRightPaneId !== "response";
    responsePaneEl.inert = responsePaneEl.hidden;
    for (const [id, el] of extraPaneEls) {
      el.hidden = desktopRightPaneId !== id;
      el.inert = el.hidden;
    }

    if (isWideTouch) {
      // Wide touch: 32px rails stay anchored; 224px overlay columns slide over editors via translate3d.
      const t = immediate ? "none" : `transform ${SETTLE_MS}ms ease-out`;
      if (leftRail) {
        leftRail.collapsedNav.hidden = false;
        leftRail.expandedAside.hidden = !leftExpanded;
        leftRail.expandedAside.setAttribute("data-overlay", "wide");
        leftRail.expandedAside.inert = !leftExpanded;
        leftRail.expandedAside.style.transition = t;
        leftRail.expandedAside.style.transform = `translate3d(${leftExpanded ? 0 : -RAIL_EXPANDED}px, 0, 0)`;
      }
      if (rightRail) {
        rightRail.collapsedNav.hidden = false;
        rightRail.expandedAside.hidden = !rightExpanded;
        rightRail.expandedAside.setAttribute("data-overlay", "wide");
        rightRail.expandedAside.inert = !rightExpanded;
        rightRail.expandedAside.style.transition = t;
        rightRail.expandedAside.style.transform = `translate3d(${rightExpanded ? 0 : RAIL_EXPANDED}px, 0, 0)`;
      }
      const scrimOn = leftExpanded || rightExpanded;
      scrimEl.hidden = !scrimOn;
      scrimEl.setAttribute("data-open", String(scrimOn));
      scrimEl.style.opacity = scrimOn ? "1" : "0";
      return;
    }

    // Desktop inline rails.
    scrimEl.hidden = true;
    scrimEl.removeAttribute("data-open");
    if (leftRail) {
      leftRail.collapsedNav.hidden = leftExpanded;
      leftRail.expandedAside.hidden = !leftExpanded;
      leftRail.expandedAside.removeAttribute("data-overlay");
      leftRail.expandedAside.inert = !leftExpanded;
      leftRail.expandedAside.style.transform = "";
      leftRail.expandedAside.style.transition = "";
    }
    if (rightRail) {
      rightRail.collapsedNav.hidden = rightExpanded;
      rightRail.expandedAside.hidden = !rightExpanded;
      rightRail.expandedAside.removeAttribute("data-overlay");
      rightRail.expandedAside.inert = !rightExpanded;
      rightRail.expandedAside.style.transform = "";
      rightRail.expandedAside.style.transition = "";
    }
  }

  function writeRailStores() {
    if (leftCfg?.store) {
      writingLeftStore = true;
      try {
        leftCfg.store.set(leftExpanded);
      } finally {
        writingLeftStore = false;
      }
    }
    if (rightCfg?.store) {
      writingRightStore = true;
      try {
        rightCfg.store.set(rightExpanded);
      } finally {
        writingRightStore = false;
      }
    }
  }

  function setRailExpanded(side, expanded, { writeStore = true } = {}) {
    if (side !== "left" && side !== "right") {
      throw sdkError("invalid_argument", 'side must be "left" or "right"');
    }
    const want = Boolean(expanded);
    if (isCompact || isWideTouch) {
      const next = setSidebars(
        { leftOpen: leftExpanded, rightOpen: rightExpanded },
        side === "left" ? { leftOpen: want, rightOpen: false } : { leftOpen: false, rightOpen: want },
      );
      leftExpanded = leftCfg ? next.leftOpen : false;
      rightExpanded = rightCfg ? next.rightOpen : false;
    } else {
      if (side === "left" && leftCfg) leftExpanded = want;
      if (side === "right" && rightCfg) rightExpanded = want;
    }
    if (writeStore) writeRailStores();
    syncLayout();
  }

  function toggleRail(side) {
    if (isCompact || isWideTouch) {
      const next = side === "left"
        ? toggleLeftSidebar({ leftOpen: leftExpanded, rightOpen: rightExpanded })
        : toggleRightSidebar({ leftOpen: leftExpanded, rightOpen: rightExpanded });
      leftExpanded = leftCfg ? next.leftOpen : false;
      rightExpanded = rightCfg ? next.rightOpen : false;
      writeRailStores();
      syncLayout();
    } else {
      setRailExpanded(side, side === "left" ? !leftExpanded : !rightExpanded);
    }
  }

  function closeBothRails() {
    if (!leftExpanded && !rightExpanded) return;
    leftExpanded = false;
    rightExpanded = false;
    writeRailStores();
    syncLayout();
  }

  function selectPaneById(id, { notify = false } = {}) {
    if (!paneWrappers.has(id)) {
      throw sdkError("invalid_argument", `unknown pane id "${String(id)}"`);
    }
    const changed = activePaneId !== id;
    activePaneId = id;
    if (id !== "request") desktopRightPaneId = id;
    if (isCompact) {
      leftExpanded = false;
      rightExpanded = false;
    }
    syncLayout();
    if (changed && notify) onPaneChange?.(activePaneId);
  }

  // ---- Unified mobile swipe stage (`drawerSwipe.js` thresholds) & wide-touch overlay rail swipe ----

  let mobileGesture = null;
  let widePull = null; // { side, mode, gesture }
  let moveAttached = false;
  const passive = { passive: true };
  const active = { passive: false };

  function detachTouchListeners() {
    if (!moveAttached) return;
    moveAttached = false;
    stageEl.removeEventListener("touchmove", onStageTouchMove, active);
    stageEl.removeEventListener("touchend", onStageTouchEnd, passive);
    stageEl.removeEventListener("touchcancel", onStageTouchCancel, passive);
  }

  function cancelRaf() {
    if (rafId) {
      caf(rafId);
      rafId = 0;
    }
  }

  function paintMobileGesture() {
    rafId = 0;
    const g = mobileGesture;
    if (!g || !g.mode) return;
    const dx = g.currentDx;
    if (g.mode === "pager") {
      const idx = activeIndex();
      const resting = -idx * stageWidth;
      const minX = -(allPanes.length - 1) * stageWidth;
      const x = clamp(resting + dx, minX, 0);
      trackEl.style.transition = "none";
      trackEl.style.willChange = "transform";
      trackEl.style.transform = `translate3d(${x}px, 0, 0)`;
    } else if (g.mode === "open-left" && leftRail) {
      const off = clamp(dx, 0, panelWidth);
      leftRail.expandedAside.style.transition = "none";
      leftRail.expandedAside.style.willChange = "transform";
      leftRail.expandedAside.style.transform = `translate3d(${off - panelWidth}px, 0, 0)`;
      scrimEl.style.transition = "none";
      scrimEl.style.opacity = String(off / panelWidth);
    } else if (g.mode === "open-right" && rightRail) {
      const off = clamp(-dx, 0, panelWidth);
      rightRail.expandedAside.style.transition = "none";
      rightRail.expandedAside.style.willChange = "transform";
      rightRail.expandedAside.style.transform = `translate3d(${panelWidth - off}px, 0, 0)`;
      scrimEl.style.transition = "none";
      scrimEl.style.opacity = String(off / panelWidth);
    } else if (g.mode === "close-left" && leftRail) {
      const off = clamp(panelWidth + dx, 0, panelWidth);
      leftRail.expandedAside.style.transition = "none";
      leftRail.expandedAside.style.willChange = "transform";
      leftRail.expandedAside.style.transform = `translate3d(${off - panelWidth}px, 0, 0)`;
      scrimEl.style.transition = "none";
      scrimEl.style.opacity = String(off / panelWidth);
    } else if (g.mode === "close-right" && rightRail) {
      const off = clamp(panelWidth - dx, 0, panelWidth);
      rightRail.expandedAside.style.transition = "none";
      rightRail.expandedAside.style.willChange = "transform";
      rightRail.expandedAside.style.transform = `translate3d(${panelWidth - off}px, 0, 0)`;
      scrimEl.style.transition = "none";
      scrimEl.style.opacity = String(off / panelWidth);
    }
  }

  function paintWidePull(settle = null) {
    rafId = 0;
    if (!widePull) return;
    const { side, mode, gesture } = widePull;
    const rail = side === "left" ? leftRail : rightRail;
    if (!rail) return;
    const mirroredDx = side === "left" ? gesture.dx : -gesture.dx;
    const reveal = pushReveal(mode, mirroredDx, { strip: RAIL_COLLAPSED, panel: RAIL_EXPANDED, settle });
    const styled = overlayStyles(reveal, side, { strip: RAIL_COLLAPSED, panel: RAIL_EXPANDED }, settle ? SETTLE_MS : 0);
    rail.expandedAside.hidden = false;
    rail.expandedAside.setAttribute("data-overlay", "wide");
    rail.expandedAside.style.cssText = `${styled.panel} will-change: transform;`;
    scrimEl.hidden = false;
    scrimEl.style.opacity = String(styled.progress);
    scrimEl.style.transition = settle ? `opacity ${SETTLE_MS}ms ease-out` : "none";
  }

  function onStageTouchStart(event) {
    if (destroyed || event.touches.length !== 1) return;
    if (!isCompact && !isWideTouch) return;
    if (editorSelectionHeld(stageEl)) return;

    const touch = event.touches[0];
    if (isCompact) {
      cancelRaf();
      measureStage();
      const rect = stageEl.getBoundingClientRect?.() ?? { left: 0, width: stageWidth };
      const localX = touch.clientX - rect.left;
      mobileGesture = {
        axis: null,
        mode: null,
        startX: touch.clientX,
        startY: touch.clientY,
        lastX: touch.clientX,
        lastTime: now(),
        velocityX: 0,
        currentDx: 0,
        startedNearLeftEdge: localX <= EDGE_ZONE,
        startedNearRightEdge: localX >= (rect.width || stageWidth) - EDGE_ZONE,
      };
      widePull = null;
    } else if (isWideTouch) {
      const target = event.target;
      let side = null;
      if (leftRail && (leftRail.collapsedNav.contains(target) || (leftExpanded && leftRail.expandedAside.contains(target)))) {
        side = "left";
      } else if (rightRail && (rightRail.collapsedNav.contains(target) || (rightExpanded && rightRail.expandedAside.contains(target)))) {
        side = "right";
      }
      if (!side) return;
      mobileGesture = null;
      widePull = { side, mode: null, gesture: beginPager({ x: touch.clientX, y: touch.clientY, time: now() }) };
    }

    if (!moveAttached) {
      moveAttached = true;
      stageEl.addEventListener("touchmove", onStageTouchMove, active);
      stageEl.addEventListener("touchend", onStageTouchEnd, passive);
      stageEl.addEventListener("touchcancel", onStageTouchCancel, passive);
    }
  }

  function onStageTouchMove(event) {
    if (event.touches.length !== 1) return;
    const touch = event.touches[0];

    if (mobileGesture) {
      const g = mobileGesture;
      if (!g.axis && editorSelectionHeld(stageEl)) {
        onStageTouchCancel();
        return;
      }
      if (g.axis === "y") return;
      const t = now();
      const dt = t - g.lastTime;
      if (dt > 0) {
        g.velocityX = g.velocityX * 0.3 + ((touch.clientX - g.lastX) / dt) * 0.7;
        g.lastX = touch.clientX;
        g.lastTime = t;
      }
      const rawDx = touch.clientX - g.startX;
      const rawDy = touch.clientY - g.startY;
      if (!g.axis) {
        if (Math.abs(rawDx) < AXIS_LOCK && Math.abs(rawDy) < AXIS_LOCK) return;
        if (Math.abs(rawDy) >= Math.abs(rawDx)) {
          g.axis = "y";
          detachTouchListeners();
          return;
        }
        g.axis = "x";
        const idx = activeIndex();
        if (leftExpanded) g.mode = rawDx < 0 ? "close-left" : null;
        else if (rightExpanded) g.mode = rawDx > 0 ? "close-right" : null;
        else if (leftRail && rawDx > 0 && (g.startedNearLeftEdge || idx === 0)) g.mode = "open-left";
        else if (rightRail && rawDx < 0 && (g.startedNearRightEdge || idx === allPanes.length - 1)) g.mode = "open-right";
        else g.mode = "pager";
      }
      if (!g.mode) return;
      g.currentDx = rawDx;
      stageEl.setAttribute("data-swiping", "true");
      if (event.cancelable) event.preventDefault();
      if (!rafId) rafId = raf(paintMobileGesture);
      return;
    }

    if (widePull) {
      const step = movePager(widePull.gesture, { x: touch.clientX, y: touch.clientY, time: now() });
      widePull.gesture = step.gesture;
      if (widePull.gesture.axis === "y") {
        widePull = null;
        detachTouchListeners();
        return;
      }
      if (!step.preventDefault) return;
      const collapsed = widePull.side === "left" ? !leftExpanded : !rightExpanded;
      const mirrored = widePull.side === "left"
        ? widePull.gesture
        : { ...widePull.gesture, dx: -widePull.gesture.dx, velocityX: -widePull.gesture.velocityX };
      if (!widePull.mode) {
        widePull.mode = pullMode(mirrored, collapsed);
        if (!widePull.mode) {
          widePull = null;
          detachTouchListeners();
          return;
        }
      }
      stageEl.setAttribute("data-swiping", "true");
      if (event.cancelable) event.preventDefault();
      if (!rafId) rafId = raf(() => paintWidePull(null));
    }
  }

  function onStageTouchEnd() {
    detachTouchListeners();
    cancelRaf();
    stageEl.removeAttribute("data-swiping");

    if (mobileGesture) {
      const g = mobileGesture;
      mobileGesture = null;
      if (!g.mode) return;
      const dx = g.currentDx;
      const vx = g.velocityX;
      if (g.mode === "pager") {
        const idx = activeIndex();
        let nextIdx = idx;
        if (commitsLeft(dx, vx)) nextIdx = Math.min(allPanes.length - 1, idx + 1);
        else if (commitsRight(dx, vx)) nextIdx = Math.max(0, idx - 1);
        const nextId = allPanes[nextIdx].id;
        selectPaneById(nextId, { notify: nextId !== activePaneId });
      } else {
        const committed = (g.mode === "open-left" || g.mode === "close-right" ? commitsRight : commitsLeft)(dx, vx);
        if (committed) {
          leftExpanded = g.mode === "open-left";
          rightExpanded = g.mode === "open-right";
          writeRailStores();
        }
        syncLayout();
      }
      return;
    }

    if (widePull) {
      const finished = widePull;
      widePull = null;
      if (!finished.mode) return;
      const mirrored = finished.side === "left"
        ? finished.gesture
        : { ...finished.gesture, dx: -finished.gesture.dx, velocityX: -finished.gesture.velocityX };
      const commits = pullCommits(finished.mode, mirrored);
      const shouldOpen = (finished.mode === "open") === commits;
      widePull = finished;
      paintWidePull(shouldOpen ? "open" : "closed");
      widePull = null;
      clearTimer(settleTimer);
      settleTimer = setTimer(() => {
        if (destroyed) return;
        setRailExpanded(finished.side, shouldOpen);
      }, SETTLE_MS);
    }
  }

  function onStageTouchCancel() {
    detachTouchListeners();
    cancelRaf();
    stageEl.removeAttribute("data-swiping");
    mobileGesture = null;
    widePull = null;
    syncLayout();
  }

  stageEl.addEventListener("touchstart", onStageTouchStart, passive);

  // ResizeObserver keeps stageWidth/panelWidth fresh without per-frame layout reads.
  let resizeObs = null;
  if (typeof win.ResizeObserver === "function") {
    resizeObs = new win.ResizeObserver(() => {
      if (destroyed) return;
      measureStage();
      if (!mobileGesture && !widePull) syncLayout({ immediate: true });
    });
    resizeObs.observe(stageEl);
  }

  // Subscribe to rail stores.
  const stopLeftStore = leftCfg?.store
    ? leftCfg.store.subscribe((val) => {
        if (destroyed || writingLeftStore || typeof val !== "boolean") return;
        setRailExpanded("left", val, { writeStore: false });
      })
    : null;
  const stopRightStore = rightCfg?.store
    ? rightCfg.store.subscribe((val) => {
        if (destroyed || writingRightStore || typeof val !== "boolean") return;
        setRailExpanded("right", val, { writeStore: false });
      })
    : null;

  // Subscribe to theme changes.
  const onThemeFn = bridge.onTheme ?? win.marasi?.ui?.on_theme;
  const stopTheme = typeof onThemeFn === "function"
    ? onThemeFn((t) => {
        if (destroyed) return;
        isCompact = Boolean(t?.compact);
        isMobile = Boolean(t?.mobile || isCompact);
        if (isCompact || isMobile) {
          const norm = setSidebars({}, { leftOpen: leftExpanded, rightOpen: rightExpanded });
          leftExpanded = leftCfg ? norm.leftOpen : false;
          rightExpanded = rightCfg ? norm.rightOpen : false;
        }
        measureStage();
        syncLayout({ immediate: true });
      })
    : null;

  // Android Back closes open mobile slide-over panel before stepping back.
  const onBackFn = bridge.onBack ?? win.marasi?.ui?.on_back;
  const stopBack = typeof onBackFn === "function"
    ? onBackFn(() => {
        if ((!isCompact && !isWideTouch) || (!leftExpanded && !rightExpanded)) return false;
        closeBothRails();
        return true;
      })
    : null;

  measureStage();
  syncLayout({ immediate: true });

  function setPair(data = {}) {
    if (destroyed) return;
    if (typeof data !== "object" || data === null || Array.isArray(data)) {
      throw sdkError("invalid_argument", "data must be an object");
    }
    if (data.request !== undefined || data.request_lang !== undefined || data.request_title !== undefined) {
      const reqValue = data.request !== undefined ? String(data.request) : requestEditor.get_value();
      if (isCompact && activePaneId !== "request") {
        pendingPair.request = { value: reqValue, lang: data.request_lang, title: data.request_title };
      } else {
        pendingPair.request = null;
        requestEditor.set_value(reqValue, { lang: data.request_lang, reset_scroll: true });
        if (data.request_title !== undefined) requestEditor.set_title(data.request_title);
      }
    }
    if (data.response !== undefined || data.response_lang !== undefined || data.response_title !== undefined) {
      const resValue = data.response !== undefined ? String(data.response) : responseEditor.get_value();
      if (isCompact && activePaneId !== "response") {
        pendingPair.response = { value: resValue, lang: data.response_lang, title: data.response_title };
      } else {
        pendingPair.response = null;
        responseEditor.set_value(resValue, { lang: data.response_lang, reset_scroll: true });
        if (data.response_title !== undefined) {
          responseTitle = data.response_title;
          if (isCompact || extraPanes.length === 0) responseEditor.set_title(data.response_title);
        }
      }
    }
  }

  async function loadPair(pairId) {
    if (destroyed) return;
    const getPairFn = bridge.getPair ?? win.marasi?.traffic?.get;
    if (typeof getPairFn !== "function") {
      throw sdkError("unsupported", "traffic.get is unavailable");
    }
    const mySeq = ++loadSeq;
    const pair = await getPairFn(pairId);
    if (destroyed || mySeq !== loadSeq || !pair) return;

    const reqText = decodeBytes(pair.request?.raw);
    const resText = decodeBytes(pair.response?.raw);
    const status = pair.response?.status_code > 0 ? String(pair.response.status_code) : "…";
    const num = pair.number ? `#${pair.number} ` : "";
    const host = pair.request?.host ?? "";
    const path = pair.request?.path ?? "";
    const method = pair.request?.method ?? "";
    const summaryTitle = `${num}${method} ${status} ${host}${path}`.trim();

    if (titleEl) titleEl.textContent = summaryTitle;
    const highlights = getTheme()?.highlights ?? {};
    const color = pair.highlight ? (highlights[pair.highlight] ?? null) : null;
    stripeEl.hidden = !color;
    stripeEl.style.background = color ?? "";

    setPair({
      request: reqText,
      response: resText,
      request_lang: "http-request",
      response_lang: "http-response",
    });
  }

  return Object.freeze({
    set_pair: setPair,
    load_pair: loadPair,
    set_highlight(color) {
      if (destroyed) return;
      const val = typeof color === "string" && color.trim() ? color.trim() : null;
      stripeEl.hidden = !val;
      stripeEl.style.background = val ?? "";
    },
    set_command_title(title) {
      if (destroyed || !titleEl) return;
      titleEl.textContent = String(title ?? "");
    },
    set_rail_actions(side, actions) {
      if (destroyed) return;
      if (side === "left" && leftRail) leftRail.setActions(actions);
      else if (side === "right" && rightRail) rightRail.setActions(actions);
      else throw sdkError("invalid_argument", `${side} rail is not configured`);
    },
    set_rail_expanded(side, expanded) {
      if (destroyed) return;
      setRailExpanded(side, expanded);
    },
    set_active_pane(id) {
      if (destroyed) return;
      selectPaneById(id, { notify: false });
    },
    get request_editor() {
      return requestEditor;
    },
    get response_editor() {
      return responseEditor;
    },
    get command_slot() {
      return commandSlot;
    },
    get left_rail_body() {
      return leftRail?.body ?? null;
    },
    get right_rail_body() {
      return rightRail?.body ?? null;
    },
    extra_pane(id) {
      return extraPaneEls.get(id) ?? null;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      loadSeq++;
      cancelRaf();
      clearTimer(settleTimer);
      detachTouchListeners();
      resizeObs?.disconnect();
      stopLeftStore?.();
      stopRightStore?.();
      stopTheme?.();
      stopBack?.();
      stageEl.removeEventListener("touchstart", onStageTouchStart, passive);
      requestEditor.destroy();
      responseEditor.destroy();
      root.remove();
    },
  });
}

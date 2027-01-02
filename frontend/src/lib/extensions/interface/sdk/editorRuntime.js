// Opt-in CodeMirror 6 + httpHighlight + worker-backed lineDiff + PairView
// runtime for rig interfaces declaring `clients["marasi-app"].editor: true`.
// Runs inside the rig's own double-sandboxed view with zero external network
// dependencies; off-thread prettify and diff run through Marasi App's bridge.
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { css } from "@codemirror/lang-css";
import { html } from "@codemirror/lang-html";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { xml } from "@codemirror/lang-xml";
import { bracketMatching, defaultHighlightStyle, foldGutter, foldKeymap, syntaxHighlighting } from "@codemirror/language";
import { Change, MergeView, unifiedMergeView } from "@codemirror/merge";
import { highlightSelectionMatches, openSearchPanel, search, searchKeymap } from "@codemirror/search";
import { Annotation, Compartment, EditorState, Prec, StateEffect } from "@codemirror/state";
import { oneDark } from "@codemirror/theme-one-dark";
import { drawSelection, EditorView, highlightActiveLineGutter, highlightSpecialChars, keymap, lineNumbers } from "@codemirror/view";
import { githubLight } from "@uiw/codemirror-theme-github";
import { editorSelectionHeld } from "../../../editorSelection.js";
import { SLICE, textInSlices } from "../../../editorText.js";
import { httpHighlighting } from "../../../httpHighlight.js";
import { hexText, rawText } from "../../../launchpad/exactText.js";
import { lineDiff } from "../../../launchpad/lineDiff.js";
import { WRAP_SUSPENDED, wrapsLines } from "../../../lineWrap.js";
import { longStrings } from "../../../longStrings.js";
import { encodeUtf8 } from "../../../service/bytes.js";
import { shortParses } from "../../../shortParses.js";
import { buildIconSvg } from "./parts/icons.js";
import { createPairViewRuntime } from "./pairViewRuntime.js";

export const EDITOR_LANGS = ["http-request", "http-response", "json", "html", "js", "css", "xml", "plain"];
export const DIFF_MODES = ["side-by-side", "unified"];
export const EDITOR_FORMS = ["http", "raw", "hex"];
export const WRAP_MODES = ["auto", "enabled", "disabled"];

const PROGRAMMATIC = Annotation.define();
const PRETTIFY_LRU_LIMIT = 12;
const COPY_FEEDBACK_MS = 1200;

function sdkError(code, message) {
  return Object.assign(new Error(message), { code });
}

function checkContainer(container) {
  if (!container || typeof container !== "object" || container.nodeType !== 1) {
    throw sdkError("invalid_argument", "container must be an HTML element");
  }
}

function checkLang(lang) {
  const value = lang ?? "plain";
  if (typeof value !== "string" || !EDITOR_LANGS.includes(value)) {
    throw sdkError("invalid_argument", `lang must be one of: ${EDITOR_LANGS.join(", ")}`);
  }
  return value;
}

function checkDiffMode(mode) {
  const value = mode ?? "side-by-side";
  if (typeof value !== "string" || !DIFF_MODES.includes(value)) {
    throw sdkError("invalid_argument", `mode must be one of: ${DIFF_MODES.join(", ")}`);
  }
  return value;
}

function checkForm(form) {
  const value = form ?? "http";
  if (typeof value !== "string" || !EDITOR_FORMS.includes(value)) {
    throw sdkError("invalid_argument", `form must be one of: ${EDITOR_FORMS.join(", ")}`);
  }
  return value;
}

function checkWrapMode(mode) {
  if (mode === undefined || mode === null) return null;
  if (typeof mode !== "string" || !WRAP_MODES.includes(mode)) {
    throw sdkError("invalid_argument", `wrap_mode must be one of: ${WRAP_MODES.join(", ")}`);
  }
  return mode;
}

function normalizeNewlines(text) {
  return text.replace(/\r\n?/g, "\n");
}

function formatForForm(raw, form) {
  if (form === "http") return raw;
  const bytes = encodeUtf8(raw);
  return form === "hex" ? hexText(bytes) : rawText(bytes);
}

function prettifyKindFor(lang) {
  if (lang === "plain") return null;
  return lang;
}

function createLru(limit = PRETTIFY_LRU_LIMIT) {
  const map = new Map();
  return {
    get(key) {
      if (!map.has(key)) return undefined;
      const val = map.get(key);
      map.delete(key);
      map.set(key, val);
      return val;
    },
    set(key, val) {
      if (map.has(key)) map.delete(key);
      map.set(key, val);
      if (map.size > limit) {
        const oldest = map.keys().next().value;
        map.delete(oldest);
      }
    },
    clear() {
      map.clear();
    },
  };
}

function langExtensions(lang, form = "http") {
  if (form !== "http") return [];
  switch (lang) {
    case "http-request":
    case "http-response":
      return [...httpHighlighting({ mode: "auto" }), foldGutter()];
    case "json":
      return [json(), foldGutter()];
    case "html":
      return [html(), foldGutter()];
    case "js":
      return [javascript(), foldGutter()];
    case "css":
      return [css(), foldGutter()];
    case "xml":
      return [xml(), foldGutter()];
    case "plain":
    default:
      return [];
  }
}

const baseTheme = EditorView.theme({
  "&": {
    height: "100%",
    maxWidth: "100%",
    fontFamily: "var(--m-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace)",
    fontSize: "var(--m-text-2xs, 0.6875rem)",
  },
  ".cm-scroller": {
    overflow: "auto",
    fontFamily: "inherit",
  },
  ".cm-lineNumbers .cm-gutterElement": {
    padding: "0 2px 0 4px",
    minWidth: "calc(2ch + 6px)",
  },
  ".cm-foldGutter span": {
    padding: "0",
  },
});

const searchCommon = {
  ".cm-panels": {
    fontFamily: "var(--m-font, system-ui)",
    fontSize: "var(--m-text-2xs, 0.6875rem)",
    backgroundColor: "var(--m-panel, #f4f4f5)",
    color: "var(--m-text, inherit)",
  },
  ".cm-panels-top": { borderBottom: "1px solid var(--m-line, rgba(127, 127, 127, 0.3))" },
  ".cm-panels-bottom": { borderTop: "1px solid var(--m-line, rgba(127, 127, 127, 0.3))" },
  ".cm-panel.cm-search": {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: "0.375rem",
    rowGap: "0.25rem",
    padding: "0.375rem 2rem 0.375rem 0.5rem",
  },
  ".cm-panel.cm-search br": { flexBasis: "100%", height: "0", content: '""' },
  ".cm-panel.cm-search input, .cm-panel.cm-search button, .cm-panel.cm-search label": { margin: "0" },
  ".cm-search .cm-textfield": {
    height: "1.5rem",
    flex: "1 1 8rem",
    minWidth: "6rem",
    maxWidth: "18rem",
    padding: "0 0.5rem",
    fontSize: "var(--m-text-2xs, 0.6875rem)",
    fontFamily: "var(--m-font, system-ui)",
    backgroundColor: "var(--m-page, #fff)",
    border: "1px solid var(--m-line, rgba(127, 127, 127, 0.35))",
    borderRadius: "0",
    outline: "none",
    color: "inherit",
  },
  ".cm-search .cm-textfield:focus": {
    borderColor: "var(--m-primary-500, #c93b2b)",
    boxShadow: "inset 0 -2px 0 var(--m-primary-500, #c93b2b)",
    outline: "2px solid transparent",
    outlineOffset: "-2px",
  },
  ".cm-searchMatch": { outline: "none", borderRadius: "0", backgroundColor: "color-mix(in srgb, var(--m-warning-500, #eab308) 28%, transparent)" },
  ".cm-searchMatch-selected": { outline: "1px solid var(--m-primary-500, #c93b2b)", backgroundColor: "color-mix(in srgb, var(--m-primary-500, #c93b2b) 35%, transparent)" },
  ".cm-search .cm-button": {
    height: "1.5rem",
    padding: "0 0.625rem",
    fontSize: "var(--m-text-2xs, 0.6875rem)",
    fontFamily: "var(--m-font, system-ui)",
    textTransform: "capitalize",
    border: "none",
    borderRadius: "0",
    backgroundImage: "none",
    cursor: "pointer",
  },
  ".cm-search .cm-button:active": { backgroundImage: "none" },
  ".cm-search label": {
    display: "inline-flex",
    alignItems: "center",
    gap: "0.25rem",
    fontSize: "var(--m-text-2xs, 0.6875rem)",
    textTransform: "capitalize",
    cursor: "pointer",
  },
  ".cm-search input[type=checkbox]": {
    width: "0.75rem",
    height: "0.75rem",
    borderRadius: "0",
    accentColor: "var(--m-primary-500, #c93b2b)",
  },
  ".cm-search button[name=close]": {
    top: "0.375rem",
    right: "0.5rem",
    width: "1.5rem",
    height: "1.5rem",
    fontSize: "1rem",
    lineHeight: "1",
    color: "color-mix(in srgb, currentColor 60%, transparent)",
    cursor: "pointer",
  },
  ".cm-search button[name=close]:hover": { color: "inherit" },
};

const searchLightTheme = Prec.high(
  EditorView.theme({
    ...searchCommon,
    ".cm-search .cm-button": {
      ...searchCommon[".cm-search .cm-button"],
      backgroundColor: "color-mix(in srgb, var(--m-primary-500, #c93b2b) 20%, transparent)",
      color: "var(--m-text, #000)",
    },
  }),
);

const searchDarkTheme = Prec.high(
  EditorView.theme(
    {
      ...searchCommon,
      ".cm-search .cm-button": {
        ...searchCommon[".cm-search .cm-button"],
        backgroundColor: "var(--m-primary-500, #c93b2b)",
        color: "#000",
      },
    },
    { dark: true },
  ),
);

const diffTheme = Prec.high(
  EditorView.theme({
    "&.cm-merge-b .cm-changedLine, &.cm-merge-b .cm-insertedLine": {
      backgroundColor: "var(--m-diff-add, rgba(34, 197, 94, 0.16))",
    },
    "&.cm-merge-a .cm-changedLine, .cm-deletedChunk": {
      backgroundColor: "var(--m-diff-del, rgba(239, 68, 68, 0.16))",
    },
  }),
);

const READONLY_BASE = [
  EditorState.readOnly.of(true),
  EditorView.editable.of(false),
  lineNumbers(),
  highlightSpecialChars(),
  drawSelection(),
  search({ top: true }),
  syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
  keymap.of([...defaultKeymap, ...searchKeymap, ...foldKeymap]),
];

const EDITABLE_BASE = [
  EditorState.readOnly.of(false),
  EditorView.editable.of(true),
  lineNumbers(),
  highlightActiveLineGutter(),
  highlightSpecialChars(),
  history(),
  drawSelection(),
  bracketMatching(),
  highlightSelectionMatches(),
  search({ top: true }),
  keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, ...foldKeymap]),
];

function themeExtensions(dark) {
  return [dark ? oneDark : githubLight, dark ? searchDarkTheme : searchLightTheme];
}

function isDarkMode(doc) {
  return doc?.documentElement?.dataset?.mTheme === "dark";
}

function observeTheme(win, onChange) {
  const root = win?.document?.documentElement;
  if (!root || typeof win.MutationObserver !== "function") return () => {};
  let current = isDarkMode(win.document);
  const observer = new win.MutationObserver(() => {
    const next = isDarkMode(win.document);
    if (next === current) return;
    current = next;
    onChange(next);
  });
  observer.observe(root, { attributes: true, attributeFilter: ["data-m-theme"] });
  return () => observer.disconnect();
}

function normalizeHeader(header) {
  if (!header) return null;
  if (header === true) {
    return {
      title: "",
      controls: { prettify: true, wrap: true, search: true, copy: true, forms: null },
      sync_prefs: null,
    };
  }
  if (typeof header !== "object" || Array.isArray(header)) {
    throw sdkError("invalid_argument", "header must be a boolean or object");
  }
  const c = header.controls;
  if (c !== undefined && (typeof c !== "object" || c === null || Array.isArray(c))) {
    throw sdkError("invalid_argument", "header.controls must be an object");
  }
  const forms = c?.forms
    ? c.forms.map((f) => checkForm(f))
    : null;
  const syncPrefs = header.sync_prefs ?? null;
  if (syncPrefs !== null && syncPrefs !== "request" && syncPrefs !== "response") {
    throw sdkError("invalid_argument", 'header.sync_prefs must be "request" or "response"');
  }
  return {
    title: typeof header.title === "string" ? header.title : "",
    controls: {
      prettify: c ? Boolean(c.prettify) : true,
      wrap: c ? Boolean(c.wrap) : true,
      search: c ? Boolean(c.search) : true,
      copy: c ? Boolean(c.copy) : true,
      forms: forms && forms.length ? forms : null,
    },
    sync_prefs: syncPrefs,
  };
}

function iconNode(doc, win, name, size = 12) {
  if (typeof win?.marasi?.ui?.icon === "function") {
    try {
      const node = win.marasi.ui.icon(name, { size });
      if (node && node.nodeType === 1) return node;
    } catch {
      // Fall back to direct SVG builder.
    }
  }
  return buildIconSvg(doc, name, { size });
}

function createHeaderBar(doc, win, headerCfg, handlers) {
  const bar = doc.createElement("div");
  bar.setAttribute("data-m-editor-head", "");

  const left = doc.createElement("div");
  left.setAttribute("data-m-editor-head-left", "");

  const titleEl = doc.createElement("span");
  titleEl.setAttribute("data-m-editor-title", "");
  titleEl.textContent = headerCfg.title;
  titleEl.hidden = !headerCfg.title;

  const slotEl = doc.createElement("div");
  slotEl.setAttribute("data-m-editor-slot", "");

  left.appendChild(titleEl);
  left.appendChild(slotEl);

  const tools = doc.createElement("div");
  tools.setAttribute("data-m-editor-tools", "");

  const formButtons = new Map();
  if (headerCfg.controls.forms) {
    const seg = doc.createElement("div");
    seg.setAttribute("data-m-editor-forms", "");
    seg.setAttribute("role", "radiogroup");
    seg.setAttribute("aria-label", "View format");
    const formList = [...headerCfg.controls.forms];
    for (const f of formList) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.setAttribute("role", "radio");
      btn.setAttribute("data-m-editor-form", f);
      btn.setAttribute("aria-checked", "false");
      btn.tabIndex = -1;
      btn.textContent = f === "http" ? "HTTP" : f === "raw" ? "Raw" : "Hex";
      btn.addEventListener("click", () => handlers.onForm?.(f));
      btn.addEventListener("keydown", (event) => {
        const idx = formList.indexOf(f);
        let next = null;
        if (event.key === "ArrowRight") next = (idx + 1) % formList.length;
        else if (event.key === "ArrowLeft") next = (idx - 1 + formList.length) % formList.length;
        else if (event.key === "Home") next = 0;
        else if (event.key === "End") next = formList.length - 1;
        if (next === null) return;
        event.preventDefault();
        const targetForm = formList[next];
        handlers.onForm?.(targetForm);
        formButtons.get(targetForm)?.focus?.();
      });
      seg.appendChild(btn);
      formButtons.set(f, btn);
    }
    tools.appendChild(seg);
  }

  let prettifyBtn = null;
  if (headerCfg.controls.prettify) {
    prettifyBtn = doc.createElement("button");
    prettifyBtn.type = "button";
    prettifyBtn.setAttribute("data-m-editor-btn", "prettify");
    prettifyBtn.setAttribute("aria-label", "Prettify");
    prettifyBtn.setAttribute("aria-pressed", "false");
    prettifyBtn.title = "Prettify";
    prettifyBtn.appendChild(iconNode(doc, win, "sparkles", 12));
    prettifyBtn.addEventListener("click", () => handlers.onPrettify?.());
    tools.appendChild(prettifyBtn);
  }

  let wrapBtn = null;
  let wrapDot = null;
  if (headerCfg.controls.wrap) {
    wrapBtn = doc.createElement("button");
    wrapBtn.type = "button";
    wrapBtn.setAttribute("data-m-editor-btn", "wrap");
    wrapBtn.setAttribute("aria-label", "Wrap lines");
    wrapBtn.setAttribute("aria-pressed", "false");
    wrapBtn.title = "Wrap lines";
    wrapBtn.appendChild(iconNode(doc, win, "wrap-text", 12));
    wrapDot = doc.createElement("span");
    wrapDot.setAttribute("data-m-wrap-paused", "");
    wrapDot.hidden = true;
    wrapBtn.appendChild(wrapDot);
    wrapBtn.addEventListener("click", () => handlers.onWrap?.());
    tools.appendChild(wrapBtn);
  }

  let searchBtn = null;
  if (headerCfg.controls.search) {
    searchBtn = doc.createElement("button");
    searchBtn.type = "button";
    searchBtn.setAttribute("data-m-editor-btn", "search");
    searchBtn.setAttribute("aria-label", "Find");
    searchBtn.title = "Find";
    searchBtn.appendChild(iconNode(doc, win, "search", 12));
    searchBtn.addEventListener("click", () => handlers.onSearch?.());
    tools.appendChild(searchBtn);
  }

  let copyBtn = null;
  let copyTimer = 0;
  if (headerCfg.controls.copy) {
    copyBtn = doc.createElement("button");
    copyBtn.type = "button";
    copyBtn.setAttribute("data-m-editor-btn", "copy");
    copyBtn.setAttribute("aria-label", "Copy");
    copyBtn.title = "Copy";
    copyBtn.appendChild(iconNode(doc, win, "copy", 12));
    copyBtn.addEventListener("click", () => {
      handlers.onCopy?.();
      if (!copyBtn) return;
      while (copyBtn.firstChild) copyBtn.removeChild(copyBtn.firstChild);
      copyBtn.appendChild(iconNode(doc, win, "check", 12));
      copyBtn.setAttribute("data-copied", "true");
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => {
        if (!copyBtn || !copyBtn.isConnected) return;
        while (copyBtn.firstChild) copyBtn.removeChild(copyBtn.firstChild);
        copyBtn.appendChild(iconNode(doc, win, "copy", 12));
        copyBtn.removeAttribute("data-copied");
      }, COPY_FEEDBACK_MS);
    });
    tools.appendChild(copyBtn);
  }

  bar.appendChild(left);
  bar.appendChild(tools);

  return {
    bar,
    slotEl,
    setTitle(text) {
      const value = String(text ?? "");
      titleEl.textContent = value;
      titleEl.hidden = !value;
    },
    sync({ prettified, wrap, wrap_paused, form, busy, canPrettify }) {
      if (prettifyBtn) {
        prettifyBtn.setAttribute("aria-pressed", String(Boolean(prettified)));
        prettifyBtn.setAttribute("aria-busy", String(Boolean(busy)));
        prettifyBtn.disabled = form !== "http" || canPrettify === false;
      }
      if (wrapBtn) {
        wrapBtn.setAttribute("aria-pressed", String(Boolean(wrap)));
        wrapBtn.title = wrap_paused ? `Wrap lines. ${WRAP_SUSPENDED}` : "Wrap lines";
        if (wrapDot) wrapDot.hidden = !wrap_paused;
      }
      for (const [f, btn] of formButtons) {
        const selected = f === form;
        btn.setAttribute("aria-checked", String(selected));
        btn.tabIndex = selected ? 0 : -1;
      }
    },
    destroy() {
      clearTimeout(copyTimer);
    },
  };
}

export function createEditorFactory(win) {
  function create_editor(container, config = {}, bridge = {}) {
    checkContainer(container);
    if (config !== undefined && (typeof config !== "object" || config === null || Array.isArray(config))) {
      throw sdkError("invalid_argument", "config must be an object");
    }
    const doc = container.ownerDocument ?? win.document;
    const headerCfg = normalizeHeader(config.header);
    const onChange = config.on_change;
    if (onChange !== undefined && typeof onChange !== "function") {
      throw sdkError("invalid_argument", "on_change must be a function");
    }
    const onStateChange = config.on_state_change;
    if (onStateChange !== undefined && typeof onStateChange !== "function") {
      throw sdkError("invalid_argument", "on_state_change must be a function");
    }

    const getTheme = () => bridge.theme?.() ?? win.marasi?.ui?.theme ?? null;
    const prefs = getTheme()?.editor_prefs ?? {};
    const syncSide = headerCfg?.sync_prefs ?? null;
    const explicitWrapMode = checkWrapMode(config.wrap_mode);
    let userOverrodePrettify = config.prettified !== undefined;
    let userOverrodeWrap = config.wrap !== undefined;

    let rawValue = config.value === undefined ? "" : String(config.value);
    let lang = checkLang(config.lang);
    let readonly = Boolean(config.readonly);
    let form = checkForm(config.form);
    let wrapMode = explicitWrapMode ?? prefs.wrap_mode ?? "auto";
    let wrap = config.wrap !== undefined
      ? Boolean(config.wrap)
      : syncSide
        ? Boolean(syncSide === "request" ? prefs.wrap_request : prefs.wrap_response)
        : false;
    let prettified = config.prettified !== undefined
      ? Boolean(config.prettified)
      : syncSide
        ? Boolean(syncSide === "request" ? prefs.prettify_request : prefs.prettify_response)
        : false;
    let wrapPaused = false;
    let busy = false;
    let dark = isDarkMode(doc);
    let destroyed = false;

    const prettifyCache = createLru(PRETTIFY_LRU_LIMIT);
    let swapSeq = 0;
    let sliceController = null;
    let prettifySeq = 0;

    // Optional header wrapper vs bare container mount (100% backwards-compatible).
    let wrapEl = null;
    let bodyEl = container;
    let headerUi = null;

    if (headerCfg) {
      wrapEl = doc.createElement("div");
      wrapEl.setAttribute("data-m-editor-wrap", "");
      headerUi = createHeaderBar(doc, win, headerCfg, {
        onPrettify: () => {
          userOverrodePrettify = true;
          setPrettified(!prettified);
        },
        onWrap: () => {
          userOverrodeWrap = true;
          setWrap(!wrap);
        },
        onSearch: () => openSearch(),
        onCopy: () => {
          const text = view ? view.state.doc.toString() : rawValue;
          const copyFn = bridge.copy ?? win.marasi?.ui?.copy;
          copyFn?.(text)?.catch?.(() => {});
        },
        onForm: (nextForm) => setForm(nextForm),
      });
      bodyEl = doc.createElement("div");
      bodyEl.setAttribute("data-m-editor-body", "");
      wrapEl.appendChild(headerUi.bar);
      wrapEl.appendChild(bodyEl);
      container.appendChild(wrapEl);
    }

    const emitState = () => {
      const snapshot = {
        prettified,
        wrap,
        wrap_paused: wrapPaused,
        form,
        busy,
      };
      headerUi?.sync({ ...snapshot, canPrettify: Boolean(prettifyKindFor(lang)) });
      onStateChange?.(snapshot);
    };

    const onSuspend = (suspended) => {
      const next = Boolean(suspended);
      if (next === wrapPaused) return;
      wrapPaused = next;
      emitState();
    };

    const updateListener = EditorView.updateListener.of((update) => {
      if (!update.docChanged) return;
      if (update.transactions.some((tr) => tr.annotation(PROGRAMMATIC))) return;
      const text = update.state.doc.toString();
      if (form === "http") rawValue = text;
      onChange?.(text);
    });

    function effectiveReadonly() {
      return readonly || form !== "http";
    }

    function buildExtensions() {
      const ro = effectiveReadonly();
      return [
        ...(ro ? READONLY_BASE : EDITABLE_BASE),
        shortParses,
        baseTheme,
        ...langExtensions(lang, form),
        ...themeExtensions(dark),
        longStrings({ wrap, mode: wrapMode, onSuspend }),
        ...(ro ? [] : [updateListener]),
      ];
    }

    function buildReadonlyState(cmDoc) {
      return EditorState.create({ doc: cmDoc, extensions: buildExtensions() });
    }

    function resetScrollIfNeeded(shouldReset) {
      if (!shouldReset || !view?.scrollDOM) return;
      view.scrollDOM.scrollTop = 0;
      view.scrollDOM.scrollLeft = 0;
    }

    function applyDisplayedText(text, { resetScroll = false } = {}) {
      if (destroyed) return;
      sliceController?.abort();
      sliceController = null;
      const mySeq = ++swapSeq;

      if (effectiveReadonly()) {
        if (text.length > SLICE) {
          const controller = new AbortController();
          sliceController = controller;
          textInSlices(text, { signal: controller.signal })
            .then((cmText) => {
              if (destroyed || mySeq !== swapSeq || controller.signal.aborted) return;
              view.setState(buildReadonlyState(cmText));
              resetScrollIfNeeded(resetScroll);
            })
            .catch(() => {});
          return;
        }
        view.setState(buildReadonlyState(text));
        resetScrollIfNeeded(resetScroll);
        return;
      }

      if (text !== view.state.doc.toString()) {
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: text },
          annotations: PROGRAMMATIC.of(true),
        });
      }
      resetScrollIfNeeded(resetScroll);
    }

    function reconfigureExtensions() {
      if (destroyed || !view) return;
      view.dispatch({ effects: StateEffect.reconfigure.of(buildExtensions()) });
    }

    function refreshDisplay({ resetScroll = false } = {}) {
      if (destroyed) return;
      const myPrettifySeq = ++prettifySeq;

      if (form !== "http") {
        busy = false;
        emitState();
        applyDisplayedText(formatForForm(rawValue, form), { resetScroll });
        return;
      }

      const kind = prettifyKindFor(lang);
      const prettifyFn = bridge.prettify ?? win.marasi?.ui?.prettify;
      if (!prettified || !kind || typeof prettifyFn !== "function" || !rawValue) {
        busy = false;
        emitState();
        applyDisplayedText(rawValue, { resetScroll });
        return;
      }

      const cacheKey = `${kind}\0${rawValue}`;
      const cached = prettifyCache.get(cacheKey);
      if (cached !== undefined) {
        busy = false;
        emitState();
        applyDisplayedText(cached, { resetScroll });
        return;
      }

      busy = true;
      emitState();
      // Show raw immediately when switching to a brand-new document if empty,
      // otherwise keep current display until prettify settles.
      Promise.resolve(prettifyFn(rawValue, { kind }))
        .then((res) => {
          if (destroyed || myPrettifySeq !== prettifySeq) return;
          const out = typeof res === "string" ? res : (res?.text ?? rawValue);
          prettifyCache.set(cacheKey, out);
          busy = false;
          emitState();
          applyDisplayedText(out, { resetScroll });
        })
        .catch(() => {
          if (destroyed || myPrettifySeq !== prettifySeq) return;
          busy = false;
          emitState();
          applyDisplayedText(rawValue, { resetScroll });
        });
    }

    const initialDoc = form === "http" ? rawValue : formatForForm(rawValue, form);
    const view = new EditorView({
      parent: bodyEl,
      state: EditorState.create({
        doc: initialDoc,
        extensions: buildExtensions(),
      }),
    });

    // Trigger initial prettify if configured on at construction time.
    if (prettified && form === "http" && rawValue) {
      refreshDisplay({ resetScroll: false });
    } else {
      emitState();
    }

    function setWrap(nextWrap) {
      if (destroyed) return;
      const val = Boolean(nextWrap);
      if (val === wrap) return;
      wrap = val;
      reconfigureExtensions();
      emitState();
    }

    function setPrettified(nextOn) {
      if (destroyed) return;
      const val = Boolean(nextOn);
      if (val === prettified && !busy) return;
      prettified = val;
      refreshDisplay({ resetScroll: false });
    }

    function setForm(nextForm) {
      if (destroyed) return;
      const checked = checkForm(nextForm);
      if (checked === form) return;
      const wasRo = effectiveReadonly();
      form = checked;
      const nowRo = effectiveReadonly();
      if (wasRo !== nowRo) {
        reconfigureExtensions();
      }
      refreshDisplay({ resetScroll: true });
    }

    function openSearch() {
      if (destroyed) return;
      openSearchPanel(view);
    }

    const stopThemeObs = observeTheme(win, (nextDark) => {
      if (destroyed || nextDark === dark) return;
      dark = nextDark;
      reconfigureExtensions();
    });

    const onThemeFn = bridge.onTheme ?? win.marasi?.ui?.on_theme;
    const stopThemeSub = typeof onThemeFn === "function"
      ? onThemeFn((t) => {
          if (destroyed) return;
          const nextDark = t?.mode === "dark";
          const nextPrefs = t?.editor_prefs;
          let needReconfig = false;
          if (nextDark !== dark) {
            dark = nextDark;
            needReconfig = true;
          }
          if (!explicitWrapMode && nextPrefs?.wrap_mode && nextPrefs.wrap_mode !== wrapMode) {
            wrapMode = nextPrefs.wrap_mode;
            needReconfig = true;
          }
          if (syncSide && nextPrefs) {
            const prefWrap = Boolean(syncSide === "request" ? nextPrefs.wrap_request : nextPrefs.wrap_response);
            const prefPretty = Boolean(syncSide === "request" ? nextPrefs.prettify_request : nextPrefs.prettify_response);
            if (!userOverrodeWrap && prefWrap !== wrap) {
              wrap = prefWrap;
              needReconfig = true;
            }
            if (!userOverrodePrettify && prefPretty !== prettified) {
              prettified = prefPretty;
              refreshDisplay({ resetScroll: false });
              needReconfig = false;
            }
          }
          if (needReconfig) {
            reconfigureExtensions();
            emitState();
          }
        })
      : null;

    return Object.freeze({
      get_value: () => (form === "http" && !prettified ? view.state.doc.toString() : rawValue),
      set_value(next, options) {
        if (destroyed) return;
        const text = String(next ?? "");
        const nextLang = options?.lang !== undefined ? checkLang(options.lang) : lang;
        const langChanged = nextLang !== lang;
        lang = nextLang;
        const valueChanged = text !== rawValue;
        rawValue = text;
        if (!valueChanged && !langChanged) return;
        const resetScroll = options?.reset_scroll !== undefined ? Boolean(options.reset_scroll) : readonly;
        if (prettified && form === "http") {
          refreshDisplay({ resetScroll });
        } else if (form !== "http") {
          applyDisplayedText(formatForForm(rawValue, form), { resetScroll });
        } else if (effectiveReadonly()) {
          // Single view.setState swaps value + lang together cleanly.
          applyDisplayedText(rawValue, { resetScroll });
        } else {
          if (langChanged) reconfigureExtensions();
          applyDisplayedText(rawValue, { resetScroll });
        }
        emitState();
      },
      set_lang(nextLang) {
        if (destroyed) return;
        const checked = checkLang(nextLang);
        if (checked === lang) return;
        lang = checked;
        reconfigureExtensions();
        if (prettified && form === "http") refreshDisplay({ resetScroll: false });
        else emitState();
      },
      set_readonly(nextReadonly) {
        if (destroyed) return;
        const ro = Boolean(nextReadonly);
        if (ro === readonly) return;
        readonly = ro;
        reconfigureExtensions();
      },
      set_wrap(nextWrap) {
        userOverrodeWrap = true;
        setWrap(nextWrap);
      },
      set_prettified(nextOn) {
        userOverrodePrettify = true;
        setPrettified(nextOn);
      },
      set_form(nextForm) {
        setForm(nextForm);
      },
      set_title(nextTitle) {
        if (destroyed) return;
        headerUi?.setTitle(nextTitle);
      },
      open_search: openSearch,
      focus() {
        if (destroyed) return;
        view.focus();
      },
      get header_slot() {
        return headerUi?.slotEl ?? null;
      },
      destroy() {
        if (destroyed) return;
        destroyed = true;
        sliceController?.abort();
        sliceController = null;
        prettifySeq++;
        prettifyCache.clear();
        stopThemeObs();
        stopThemeSub?.();
        headerUi?.destroy();
        view.destroy();
        wrapEl?.remove();
      },
    });
  }

  function create_diff(container, config, bridge = {}) {
    checkContainer(container);
    if (typeof config !== "object" || config === null || Array.isArray(config)) {
      throw sdkError("invalid_argument", "config must be an object");
    }
    const doc = container.ownerDocument ?? win.document;
    const headerCfg = normalizeHeader(config.header);
    const getTheme = () => bridge.theme?.() ?? win.marasi?.ui?.theme ?? null;

    let state = {
      left: config.left === undefined ? "" : String(config.left),
      right: config.right === undefined ? "" : String(config.right),
      left_label: typeof config.left_label === "string" ? config.left_label : "",
      right_label: typeof config.right_label === "string" ? config.right_label : "",
      lang: checkLang(config.lang),
      mode: checkDiffMode(config.mode),
      wrap: Boolean(config.wrap),
      wrap_mode: checkWrapMode(config.wrap_mode) ?? getTheme()?.editor_prefs?.wrap_mode ?? "auto",
      prettified: Boolean(config.prettified),
      form: checkForm(config.form),
    };

    let stats = Object.freeze({ changed_lines: 0, truncated: false });
    let wrapPaused = false;
    let busy = false;
    let dark = isDarkMode(doc);
    let instance = null;
    let destroyed = false;
    let diffSeq = 0;
    const prettifyCache = createLru(PRETTIFY_LRU_LIMIT);

    let wrapEl = null;
    let bodyEl = container;
    let headerUi = null;
    let labelsEl = null;
    let statsBadge = null;

    if (headerCfg || state.left_label || state.right_label) {
      wrapEl = doc.createElement("div");
      wrapEl.setAttribute("data-m-diff-wrap", "");
      if (headerCfg) {
        headerUi = createHeaderBar(doc, win, headerCfg, {
          onPrettify: () => {
            state = { ...state, prettified: !state.prettified };
            computeAndBuild();
          },
          onWrap: () => {
            state = { ...state, wrap: !state.wrap };
            computeAndBuild();
          },
          onSearch: () => {
            if (!instance) return;
            const target = state.mode === "unified" ? instance : instance.b;
            if (target) openSearchPanel(target);
          },
          onCopy: () => {
            const copyFn = bridge.copy ?? win.marasi?.ui?.copy;
            copyFn?.(state.right)?.catch?.(() => {});
          },
          onForm: (nextForm) => {
            state = { ...state, form: checkForm(nextForm) };
            computeAndBuild();
          },
        });
        statsBadge = doc.createElement("span");
        statsBadge.className = "m-badge";
        statsBadge.setAttribute("data-m-diff-stats", "");
        statsBadge.hidden = true;
        headerUi.slotEl.appendChild(statsBadge);
        wrapEl.appendChild(headerUi.bar);
      }

      if (state.left_label || state.right_label) {
        labelsEl = doc.createElement("div");
        labelsEl.setAttribute("data-m-diff-labels", "");
        const leftSpan = doc.createElement("span");
        leftSpan.setAttribute("data-m-diff-label", "left");
        leftSpan.textContent = state.left_label;
        const rightSpan = doc.createElement("span");
        rightSpan.setAttribute("data-m-diff-label", "right");
        rightSpan.textContent = state.right_label;
        labelsEl.appendChild(leftSpan);
        labelsEl.appendChild(rightSpan);
        wrapEl.appendChild(labelsEl);
      }

      bodyEl = doc.createElement("div");
      bodyEl.setAttribute("data-m-diff-body", "");
      wrapEl.appendChild(bodyEl);
      container.appendChild(wrapEl);
    }

    function syncHeader() {
      headerUi?.sync({
        prettified: state.prettified,
        wrap: state.wrap,
        wrap_paused: wrapPaused,
        form: state.form,
        busy,
        canPrettify: Boolean(prettifyKindFor(state.lang)),
      });
      if (statsBadge) {
        if (stats.changed_lines > 0) {
          statsBadge.textContent = `${stats.changed_lines} changed${stats.truncated ? " (coarse)" : ""}`;
          statsBadge.hidden = false;
        } else {
          statsBadge.textContent = "Identical";
          statsBadge.hidden = false;
        }
      }
      if (labelsEl) {
        const leftSpan = labelsEl.querySelector('[data-m-diff-label="left"]');
        const rightSpan = labelsEl.querySelector('[data-m-diff-label="right"]');
        if (leftSpan) leftSpan.textContent = state.left_label;
        if (rightSpan) rightSpan.textContent = state.right_label;
        labelsEl.hidden = state.mode === "unified" || (!state.left_label && !state.right_label);
      }
    }

    function mountMergeView(leftText, rightText, diffResult) {
      if (destroyed) return;
      instance?.destroy();
      const canWrap =
        wrapsLines(leftText, state.wrap, state.wrap_mode) &&
        wrapsLines(rightText, state.wrap, state.wrap_mode);
      wrapPaused = state.wrap && !canWrap;

      const changes = diffResult?.changes
        ? diffResult.changes.map((c) => new Change(c.fromA, c.toA, c.fromB, c.toB))
        : null;
      const coarse = Boolean(diffResult?.coarse);
      stats = Object.freeze({
        changed_lines: diffResult?.changedLines ?? 0,
        truncated: Boolean(coarse || (diffResult && !diffResult.precise)),
      });

      const common = [
        lineNumbers(),
        highlightSpecialChars(),
        drawSelection(),
        search({ top: true }),
        keymap.of([...searchKeymap, ...foldKeymap]),
        shortParses,
        baseTheme,
        diffTheme,
        ...themeExtensions(dark),
        ...langExtensions(state.lang, state.form),
        EditorState.readOnly.of(true),
        EditorView.editable.of(false),
        canWrap ? EditorView.lineWrapping : [],
      ];

      const mergeOptions = {
        ...(!coarse && { collapseUnchanged: { margin: 3, minSize: 4 } }),
        ...(changes && { diffConfig: { override: () => changes } }),
      };

      if (state.mode === "unified") {
        instance = new EditorView({
          parent: bodyEl,
          state: EditorState.create({
            doc: rightText,
            extensions: [
              ...common,
              unifiedMergeView({
                original: leftText,
                mergeControls: false,
                ...mergeOptions,
              }),
            ],
          }),
        });
      } else {
        instance = new MergeView({
          parent: bodyEl,
          a: { doc: leftText, extensions: common },
          b: { doc: rightText, extensions: common },
          ...mergeOptions,
        });
        if (instance.dom) {
          instance.dom.style.maxWidth = "100%";
          instance.dom.style.overflowX = "auto";
        }
      }
      syncHeader();
    }

    async function resolveSideText(raw) {
      if (state.form !== "http") return formatForForm(raw, state.form);
      const kind = prettifyKindFor(state.lang);
      const prettifyFn = bridge.prettify ?? win.marasi?.ui?.prettify;
      if (!state.prettified || !kind || typeof prettifyFn !== "function" || !raw) return raw;
      const key = `${kind}\0${raw}`;
      const cached = prettifyCache.get(key);
      if (cached !== undefined) return cached;
      try {
        const res = await prettifyFn(raw, { kind });
        const out = typeof res === "string" ? res : (res?.text ?? raw);
        prettifyCache.set(key, out);
        return out;
      } catch {
        return raw;
      }
    }

    function computeAndBuild() {
      if (destroyed) return;
      const mySeq = ++diffSeq;
      const diffFn = bridge.diff;

      // Fast synchronous path when not prettifying and no async worker bridge is wired.
      const needsPrettify = state.prettified && state.form === "http" && Boolean(prettifyKindFor(state.lang));
      if (!needsPrettify && typeof diffFn !== "function") {
        const leftText = formatForForm(state.left, state.form);
        const rightText = formatForForm(state.right, state.form);
        const diffResult = lineDiff(normalizeNewlines(leftText), normalizeNewlines(rightText));
        busy = false;
        mountMergeView(leftText, rightText, diffResult);
        return;
      }

      // Mount synchronously on first paint if no instance yet (avoids blank flash before worker replies).
      if (!instance && !needsPrettify) {
        const leftText = formatForForm(state.left, state.form);
        const rightText = formatForForm(state.right, state.form);
        const quick = leftText.length + rightText.length < 32_768
          ? lineDiff(normalizeNewlines(leftText), normalizeNewlines(rightText))
          : null;
        if (quick) {
          mountMergeView(leftText, rightText, quick);
          return;
        }
      }

      busy = true;
      syncHeader();

      Promise.all([resolveSideText(state.left), resolveSideText(state.right)])
        .then(async ([leftText, rightText]) => {
          if (destroyed || mySeq !== diffSeq) return;
          let diffResult;
          if (typeof diffFn === "function") {
            try {
              diffResult = await diffFn(leftText, rightText);
            } catch {
              if (destroyed || mySeq !== diffSeq) return;
              diffResult = lineDiff(normalizeNewlines(leftText), normalizeNewlines(rightText));
            }
          } else {
            diffResult = lineDiff(normalizeNewlines(leftText), normalizeNewlines(rightText));
          }
          if (destroyed || mySeq !== diffSeq) return;
          busy = false;
          mountMergeView(leftText, rightText, diffResult);
        })
        .catch(() => {
          if (destroyed || mySeq !== diffSeq) return;
          busy = false;
          syncHeader();
        });
    }

    computeAndBuild();

    const stopThemeObs = observeTheme(win, (nextDark) => {
      if (destroyed || nextDark === dark) return;
      dark = nextDark;
      computeAndBuild();
    });

    const onThemeFn = bridge.onTheme ?? win.marasi?.ui?.on_theme;
    const stopThemeSub = typeof onThemeFn === "function"
      ? onThemeFn((t) => {
          if (destroyed) return;
          const nextDark = t?.mode === "dark";
          if (nextDark !== dark) {
            dark = nextDark;
            computeAndBuild();
          }
        })
      : null;

    return Object.freeze({
      update(next = {}) {
        if (destroyed) return;
        if (typeof next !== "object" || next === null || Array.isArray(next)) {
          throw sdkError("invalid_argument", "config must be an object");
        }
        state = {
          left: next.left !== undefined ? String(next.left) : state.left,
          right: next.right !== undefined ? String(next.right) : state.right,
          left_label: next.left_label !== undefined ? String(next.left_label) : state.left_label,
          right_label: next.right_label !== undefined ? String(next.right_label) : state.right_label,
          lang: next.lang !== undefined ? checkLang(next.lang) : state.lang,
          mode: next.mode !== undefined ? checkDiffMode(next.mode) : state.mode,
          wrap: next.wrap !== undefined ? Boolean(next.wrap) : state.wrap,
          wrap_mode: next.wrap_mode !== undefined ? (checkWrapMode(next.wrap_mode) ?? state.wrap_mode) : state.wrap_mode,
          prettified: next.prettified !== undefined ? Boolean(next.prettified) : state.prettified,
          form: next.form !== undefined ? checkForm(next.form) : state.form,
        };
        computeAndBuild();
      },
      get_stats() {
        return stats;
      },
      get header_slot() {
        return headerUi?.slotEl ?? null;
      },
      destroy() {
        if (destroyed) return;
        destroyed = true;
        diffSeq++;
        prettifyCache.clear();
        stopThemeObs();
        stopThemeSub?.();
        headerUi?.destroy();
        instance?.destroy();
        instance = null;
        wrapEl?.remove();
      },
    });
  }

  function create_pair_view(container, config = {}, bridge = {}) {
    return createPairViewRuntime(container, config, { create_editor, win, bridge });
  }

  return { create_editor, create_diff, create_pair_view, editorSelectionHeld };
}

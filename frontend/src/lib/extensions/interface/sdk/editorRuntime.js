// Opt-in CodeMirror 6 + httpHighlight + MergeView runtime for rig interfaces
// declaring `clients["marasi-app"].editor: true`. Runs inside the rig's own
// double-sandboxed view with zero external network or worker dependencies.
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { css } from "@codemirror/lang-css";
import { html } from "@codemirror/lang-html";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { xml } from "@codemirror/lang-xml";
import { bracketMatching, foldGutter, foldKeymap } from "@codemirror/language";
import { MergeView, unifiedMergeView } from "@codemirror/merge";
import { highlightSelectionMatches, openSearchPanel, search, searchKeymap } from "@codemirror/search";
import { Annotation, Compartment, EditorState, Prec } from "@codemirror/state";
import { oneDark } from "@codemirror/theme-one-dark";
import { drawSelection, EditorView, highlightActiveLineGutter, highlightSpecialChars, keymap, lineNumbers } from "@codemirror/view";
import { githubLight } from "@uiw/codemirror-theme-github";
import { httpHighlighting } from "../../../httpHighlight.js";
import { shortParses } from "../../../shortParses.js";

export const EDITOR_LANGS = ["http-request", "http-response", "json", "html", "js", "css", "xml", "plain"];
export const DIFF_MODES = ["side-by-side", "unified"];

const PROGRAMMATIC = Annotation.define();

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

function langExtensions(lang) {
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
    color: "inherit",
    opacity: "0.6",
    cursor: "pointer",
  },
  ".cm-search button[name=close]:hover": { opacity: "1" },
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

export function createEditorFactory(win) {
  function create_editor(container, config = {}) {
    checkContainer(container);
    if (config !== undefined && (typeof config !== "object" || config === null || Array.isArray(config))) {
      throw sdkError("invalid_argument", "config must be an object");
    }
    const value = config.value === undefined ? "" : String(config.value);
    const lang = checkLang(config.lang);
    const readonly = Boolean(config.readonly);
    const wrap = Boolean(config.wrap);
    const onChange = config.on_change;
    if (onChange !== undefined && typeof onChange !== "function") {
      throw sdkError("invalid_argument", "on_change must be a function");
    }

    const langComp = new Compartment();
    const themeComp = new Compartment();
    const readonlyComp = new Compartment();
    const wrapComp = new Compartment();
    const dark = isDarkMode(win.document);

    let destroyed = false;
    const view = new EditorView({
      parent: container,
      state: EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          highlightSpecialChars(),
          history(),
          drawSelection(),
          bracketMatching(),
          highlightSelectionMatches(),
          search({ top: true }),
          shortParses,
          baseTheme,
          keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, ...foldKeymap]),
          langComp.of(langExtensions(lang)),
          themeComp.of(themeExtensions(dark)),
          readonlyComp.of([EditorState.readOnly.of(readonly), EditorView.editable.of(!readonly)]),
          wrapComp.of(wrap ? EditorView.lineWrapping : []),
          EditorView.updateListener.of((update) => {
            if (!onChange || !update.docChanged) return;
            if (update.transactions.some((tr) => tr.annotation(PROGRAMMATIC))) return;
            onChange(update.state.doc.toString());
          }),
        ],
      }),
    });

    const stopTheme = observeTheme(win, (nextDark) => {
      if (destroyed) return;
      view.dispatch({ effects: themeComp.reconfigure(themeExtensions(nextDark)) });
    });

    return Object.freeze({
      get_value: () => view.state.doc.toString(),
      set_value(next) {
        if (destroyed) return;
        const text = String(next ?? "");
        if (text === view.state.doc.toString()) return;
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: text },
          annotations: PROGRAMMATIC.of(true),
        });
      },
      set_lang(nextLang) {
        if (destroyed) return;
        const checked = checkLang(nextLang);
        view.dispatch({ effects: langComp.reconfigure(langExtensions(checked)) });
      },
      set_readonly(nextReadonly) {
        if (destroyed) return;
        const ro = Boolean(nextReadonly);
        view.dispatch({ effects: readonlyComp.reconfigure([EditorState.readOnly.of(ro), EditorView.editable.of(!ro)]) });
      },
      set_wrap(nextWrap) {
        if (destroyed) return;
        view.dispatch({ effects: wrapComp.reconfigure(nextWrap ? EditorView.lineWrapping : []) });
      },
      open_search() {
        if (destroyed) return;
        openSearchPanel(view);
      },
      focus() {
        if (destroyed) return;
        view.focus();
      },
      destroy() {
        if (destroyed) return;
        destroyed = true;
        stopTheme();
        view.destroy();
      },
    });
  }

  function create_diff(container, config) {
    checkContainer(container);
    if (typeof config !== "object" || config === null || Array.isArray(config)) {
      throw sdkError("invalid_argument", "config must be an object");
    }
    let state = {
      left: config.left === undefined ? "" : String(config.left),
      right: config.right === undefined ? "" : String(config.right),
      lang: checkLang(config.lang),
      mode: checkDiffMode(config.mode),
      wrap: Boolean(config.wrap),
    };

    let instance = null;
    let destroyed = false;

    const build = (dark) => {
      instance?.destroy();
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
        ...langExtensions(state.lang),
        EditorState.readOnly.of(true),
        EditorView.editable.of(false),
        state.wrap ? EditorView.lineWrapping : [],
      ];

      if (state.mode === "unified") {
        instance = new EditorView({
          parent: container,
          state: EditorState.create({
            doc: state.right,
            extensions: [
              ...common,
              unifiedMergeView({
                original: state.left,
                mergeControls: false,
                collapseUnchanged: { margin: 3, minSize: 4 },
              }),
            ],
          }),
        });
      } else {
        instance = new MergeView({
          parent: container,
          a: { doc: state.left, extensions: common },
          b: { doc: state.right, extensions: common },
          collapseUnchanged: { margin: 3, minSize: 4 },
        });
        if (instance.dom) {
          instance.dom.style.maxWidth = "100%";
          instance.dom.style.overflowX = "auto";
        }
      }
    };

    build(isDarkMode(win.document));
    const stopTheme = observeTheme(win, (nextDark) => {
      if (!destroyed) build(nextDark);
    });

    return Object.freeze({
      update(next = {}) {
        if (destroyed) return;
        if (typeof next !== "object" || next === null || Array.isArray(next)) {
          throw sdkError("invalid_argument", "config must be an object");
        }
        state = {
          left: next.left !== undefined ? String(next.left) : state.left,
          right: next.right !== undefined ? String(next.right) : state.right,
          lang: next.lang !== undefined ? checkLang(next.lang) : state.lang,
          mode: next.mode !== undefined ? checkDiffMode(next.mode) : state.mode,
          wrap: next.wrap !== undefined ? Boolean(next.wrap) : state.wrap,
        };
        build(isDarkMode(win.document));
      },
      destroy() {
        if (destroyed) return;
        destroyed = true;
        stopTheme();
        instance?.destroy();
        instance = null;
      },
    });
  }

  return { create_editor, create_diff };
}

// Pure CodeMirror 6 configuration and artifact autocomplete for Logbook
// Markdown fields (finding Writeup, Treatment plan, test case Note, and retest
// notes). Kept DOM-free so `node --test` can exercise completion contexts,
// fenced code-block parsing, and EditorState reconfiguration directly.
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  closeCompletion,
  completionKeymap,
  completionStatus,
  pickedCompletion,
} from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { css } from "@codemirror/lang-css";
import { html } from "@codemirror/lang-html";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { xml } from "@codemirror/lang-xml";
import {
  bracketMatching,
  defaultHighlightStyle,
  indentOnInput,
  indentUnit,
  syntaxHighlighting,
} from "@codemirror/language";
import { highlightSelectionMatches, searchKeymap } from "@codemirror/search";
import { Compartment, EditorState, Prec } from "@codemirror/state";
import {
  EditorView,
  drawSelection,
  dropCursor,
  highlightSpecialChars,
  keymap,
  placeholder as placeholderExt,
} from "@codemirror/view";
import { luaLanguage } from "../editorLua.js";
import { editorTheme } from "../editorTheme.js";
import { httpHighlighting } from "../httpHighlight.js";
import { formatSize, previewOf } from "./artifacts.js";
import { artifactMarkdown } from "./markdown.js";

// Cached language singletons for fenced code blocks inside Markdown.
let codeLanguageMap = null;
function getCodeLanguageMap() {
  if (codeLanguageMap) return codeLanguageMap;
  const jsLang = javascript().language;
  const jsxLang = javascript({ jsx: true }).language;
  const tsLang = javascript({ typescript: true }).language;
  const tsxLang = javascript({ jsx: true, typescript: true }).language;
  const jsonLang = json().language;
  const htmlLang = html().language;
  const cssLang = css().language;
  const xmlLang = xml().language;
  const httpLang = httpHighlighting({ mode: "enabled" })[0] ?? null;
  codeLanguageMap = new Map([
    ["js", jsLang],
    ["javascript", jsLang],
    ["mjs", jsLang],
    ["cjs", jsLang],
    ["jsx", jsxLang],
    ["ts", tsLang],
    ["typescript", tsLang],
    ["mts", tsLang],
    ["cts", tsLang],
    ["tsx", tsxLang],
    ["json", jsonLang],
    ["jsonc", jsonLang],
    ["har", jsonLang],
    ["html", htmlLang],
    ["htm", htmlLang],
    ["css", cssLang],
    ["xml", xmlLang],
    ["svg", xmlLang],
    ["xhtml", xmlLang],
    ["lua", luaLanguage],
    ...(httpLang ? [["http", httpLang]] : []),
  ]);
  return codeLanguageMap;
}

/**
 * Resolves a Markdown fenced code-block info string (e.g. `"js"`, `"http"`,
 * `"json title=resp"`) to an installed CodeMirror `Language`, or `null`.
 */
export function markdownCodeLanguages(info) {
  const token = String(info ?? "").trim().split(/\s+/)[0]?.toLowerCase() ?? "";
  if (!token) return null;
  return getCodeLanguageMap().get(token) ?? null;
}

const MARKDOWN_LANGUAGE = markdown({
  base: markdownLanguage,
  codeLanguages: markdownCodeLanguages,
  completeHTMLTags: false,
});

// Logbook body text scale (`text-xs` = 0.75rem, relaxed line height) with
// prose padding and zero border-radius. All font sizes stay in rem so Text
// size scaling applies uniformly.
const MARKDOWN_BASE_THEME = EditorView.theme({
  "&": {
    fontSize: "0.75rem",
    lineHeight: "1.625",
  },
  ".cm-scroller": {
    fontFamily: "var(--theme-font-family-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace)",
    lineHeight: "1.625",
    overscrollBehavior: "contain",
  },
  ".cm-content": {
    padding: "0.5rem 0.625rem",
  },
  ".cm-line": {
    padding: "0",
  },
});

const MARKDOWN_FILL_THEME = EditorView.theme({
  "&": { height: "100%" },
  ".cm-scroller": { overflow: "auto" },
});

const MARKDOWN_AUTOGROW_THEME = EditorView.theme({
  "&": { minHeight: "5.5rem" },
  ".cm-scroller": { overflowX: "auto", overflowY: "hidden" },
});

const MARKDOWN_BASE_EXTENSIONS = [
  indentUnit.of("  "),
  highlightSpecialChars(),
  history(),
  drawSelection(),
  dropCursor(),
  EditorState.allowMultipleSelections.of(true),
  indentOnInput(),
  syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
  bracketMatching(),
  closeBrackets(),
  highlightSelectionMatches(),
  MARKDOWN_LANGUAGE,
  keymap.of([
    ...closeBracketsKeymap,
    ...defaultKeymap,
    ...searchKeymap,
    ...historyKeymap,
    ...completionKeymap,
    indentWithTab,
  ]),
  MARKDOWN_BASE_THEME,
];

/**
 * Filters a record's Artifacts list to persisted artifacts that have a real ID
 * (skipping unsaved modal uploads whose IDs are temporary `staged-*` keys).
 */
export function savedArtifactsOf(artifacts) {
  if (!Array.isArray(artifacts)) return [];
  return artifacts.filter(
    (artifact) =>
      artifact != null &&
      artifact.ID != null &&
      String(artifact.ID).length > 0 &&
      !artifact.File &&
      !String(artifact.ID).startsWith("staged-"),
  );
}

function artifactDetail(artifact) {
  const mime = artifact.MimeType?.trim() || "unknown";
  if (artifact.Size != null) return `${mime} · ${formatSize(artifact.Size)}`;
  return mime;
}

function matchesArtifact(artifact, query) {
  if (!query) return true;
  const q = query.toLowerCase();
  return (
    String(artifact.Filename ?? "").toLowerCase().includes(q) ||
    String(artifact.ID ?? "").toLowerCase().includes(q) ||
    String(artifact.MimeType ?? "").toLowerCase().includes(q)
  );
}

function makeReferenceOption(artifact, { boost = 0, swallowClosingBracket = false } = {}) {
  const label = String(artifact.Filename ?? "").trim() || String(artifact.ID);
  const reference = artifactMarkdown(artifact);
  const isImage = previewOf(artifact) === "image";
  return {
    label,
    detail: artifactDetail(artifact),
    type: isImage ? "class" : "file",
    boost,
    apply(view, completion, from, to) {
      let replaceTo = to;
      if (
        swallowClosingBracket &&
        view.state.doc.sliceString(to, to + 1) === "]" &&
        view.state.doc.sliceString(to + 1, to + 2) !== "("
      ) {
        replaceTo = to + 1;
      }
      view.dispatch({
        changes: { from, to: replaceTo, insert: reference },
        selection: { anchor: from + reference.length },
        annotations: pickedCompletion.of(completion),
      });
    },
  };
}

function makeUriOption(artifact) {
  const label = String(artifact.Filename ?? "").trim() || String(artifact.ID);
  const uri = `artifact:${artifact.ID}`;
  const isImage = previewOf(artifact) === "image";
  return {
    label,
    detail: artifactDetail(artifact),
    type: isImage ? "class" : "file",
    apply(view, completion, from, to) {
      const hasCloseParen = view.state.doc.sliceString(to, to + 1) === ")";
      const insert = hasCloseParen ? uri : `${uri})`;
      const cursor = hasCloseParen ? from + uri.length + 1 : from + insert.length;
      view.dispatch({
        changes: { from, to, insert },
        selection: { anchor: cursor },
        annotations: pickedCompletion.of(completion),
      });
    },
  };
}

/**
 * CodeMirror completion source for the current record's saved artifacts.
 * Triggers on `artifact:` (or inside `](artifact:`) and `![`, and on explicit
 * invocation (`Ctrl+Space`).
 */
export function artifactCompletionSource(getArtifacts) {
  return function completeArtifacts(context) {
    const artifacts = savedArtifactsOf(getArtifacts?.());
    if (!artifacts.length) return null;

    // 1. Inside an existing Markdown link/image destination: `](artifact:<query>`
    const inDestination = context.matchBefore(/\]\(artifact:[^\s)\n]*/i);
    if (inDestination) {
      const uriStart = inDestination.from + 2; // skip `](`
      const query = inDestination.text.slice("](artifact:".length);
      const options = artifacts
        .filter((a) => matchesArtifact(a, query))
        .map((a) => makeUriOption(a));
      if (!options.length) return null;
      return { from: uriStart, options, filter: false };
    }

    // 2. Bare `artifact:<query>` anywhere in prose.
    const bareArtifact = context.matchBefore(/artifact:[^\s)\]]*/i);
    if (bareArtifact) {
      const query = bareArtifact.text.slice("artifact:".length);
      const options = artifacts
        .filter((a) => matchesArtifact(a, query))
        .map((a) => makeReferenceOption(a));
      if (!options.length) return null;
      return { from: bareArtifact.from, options, filter: false };
    }

    // 3. Image reference prefix `![<query>` (boosts images, still lists all files).
    const imageBang = context.matchBefore(/!\[[^\]\n]*/);
    if (imageBang) {
      const query = imageBang.text.slice(2);
      const options = artifacts
        .filter((a) => matchesArtifact(a, query))
        .map((a) =>
          makeReferenceOption(a, {
            boost: previewOf(a) === "image" ? 10 : 0,
            swallowClosingBracket: true,
          }),
        );
      if (!options.length) return null;
      return { from: imageBang.from, options, filter: false };
    }

    // 4. Explicit invocation (Ctrl+Space) anywhere in prose.
    if (context.explicit) {
      const word = context.matchBefore(/[^\s[\]()]+/);
      const query = word ? word.text : "";
      const options = artifacts
        .filter((a) => matchesArtifact(a, query))
        .map((a) => makeReferenceOption(a));
      if (!options.length) return null;
      return { from: word ? word.from : context.pos, options, filter: false };
    }

    return null;
  };
}

/** Creates the reconfigurable CodeMirror compartments for a Logbook Markdown editor. */
export function createMarkdownCompartments() {
  return {
    theme: new Compartment(),
    wrap: new Compartment(),
    vim: new Compartment(),
    ro: new Compartment(),
    placeholder: new Compartment(),
    attrs: new Compartment(),
  };
}

/** Computes the active compartment values for a Logbook Markdown editor. */
export function markdownCompartmentValues({
  light = false,
  wrap = true,
  vimExtension = [],
  readonly = false,
  placeholder = "",
  ariaLabel = "",
  fieldId = "",
} = {}) {
  const contentAttrs = { spellcheck: "true" };
  if (ariaLabel) contentAttrs["aria-label"] = ariaLabel;
  if (fieldId) contentAttrs.id = fieldId;
  return {
    theme: editorTheme(light, { findButton: false }),
    wrap: wrap ? EditorView.lineWrapping : [],
    vim: vimExtension,
    ro: [EditorView.editable.of(!readonly), EditorState.readOnly.of(readonly)],
    placeholder: placeholder ? placeholderExt(placeholder) : [],
    attrs: EditorView.contentAttributes.of(contentAttrs),
  };
}

/**
 * Builds a CodeMirror 6 `EditorState` for Logbook Markdown editing with GFM +
 * fenced code-block highlighting, live `artifact:`/`![` autocomplete, zero-lag
 * `onChange`, and optional `Mod-Enter` (`onSave`) / `Escape` (`onLeave`) hooks.
 */
export function buildMarkdownEditorState({
  doc = "",
  compartments = createMarkdownCompartments(),
  values = markdownCompartmentValues(),
  getArtifacts = () => [],
  onChange = null,
  onSave = null,
  onLeave = null,
  autoGrow = false,
} = {}) {
  const extensions = [
    ...MARKDOWN_BASE_EXTENSIONS,
    autoGrow ? MARKDOWN_AUTOGROW_THEME : MARKDOWN_FILL_THEME,
    autocompletion({
      override: [artifactCompletionSource(getArtifacts)],
      activateOnTyping: true,
    }),
    compartments.theme.of(values.theme),
    compartments.wrap.of(values.wrap),
    compartments.vim.of(values.vim),
    compartments.ro.of(values.ro),
    compartments.placeholder.of(values.placeholder),
    compartments.attrs.of(values.attrs),
  ];

  // Run before Vim and defaultKeymap so ⌘↵ / Ctrl+↵ never inserts a blank line
  // and Escape closes an open autocomplete popup before Vim or leave sees it.
  extensions.push(
    Prec.highest(
      EditorView.domEventHandlers({
        keydown(event, view) {
          if (onSave && event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            event.stopPropagation();
            onSave();
            return true;
          }
          if (event.key === "Escape" && completionStatus(view.state) !== null) {
            closeCompletion(view);
            event.preventDefault();
            event.stopPropagation();
            return true;
          }
          return false;
        },
      }),
    ),
  );

  if (onLeave) {
    // Runs only after completionKeymap, searchKeymap, and Vim insert/visual
    // mode have declined Escape.
    extensions.push(
      Prec.lowest(
        keymap.of([
          {
            key: "Escape",
            run() {
              onLeave();
              return true;
            },
          },
        ]),
      ),
    );
  }

  if (onChange) {
    extensions.push(
      EditorView.updateListener.of((update) => {
        if (!update.docChanged) return;
        onChange(update.state.doc.toString());
      }),
    );
  }

  return EditorState.create({ doc, extensions });
}

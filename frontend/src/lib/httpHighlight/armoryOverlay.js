import { StateField } from "@codemirror/state";
import { Decoration, EditorView } from "@codemirror/view";
import { findClosingMarker, findClosingTemplateAction, functionCallEnd } from "./armoryMarkers.js";

const markerMark = Decoration.mark({ class: "cm-armory-marker" });
const chainMark = Decoration.mark({ class: "cm-armory-chain" });
const templateMark = Decoration.mark({ class: "cm-armory-template" });

/** Appends the decorations of the calls chained after a closing `@@` to `ranges`, and returns where the last one ends. */
function scanFunctionChain(text, start, ranges) {
  let i = start;
  for (let end; (end = functionCallEnd(text, i)) > i; i = end) ranges.push(chainMark.range(i, end));
  return i;
}

/**
 * Returns the document offset immediately after the first blank line (head/body
 * separator), or -1 if the document has no blank line.
 */
function findBodyStart(doc) {
  for (let n = 1; n <= doc.lines; n++) {
    const line = doc.line(n);
    const content = line.text.endsWith("\r") ? line.text.slice(0, -1) : line.text;
    if (content.length === 0) {
      return Math.min(line.to + 1, doc.length);
    }
  }
  return -1;
}

function computeScanEnd(doc, bodyLimit) {
  if (Number.isFinite(bodyLimit) && doc.length >= bodyLimit) {
    const bodyStart = findBodyStart(doc);
    if (bodyStart >= 0 && doc.length - bodyStart >= bodyLimit) {
      return { scanEnd: bodyStart, skippedBody: true };
    }
  }
  return { scanEnd: doc.length, skippedBody: false };
}

function buildArmoryDecorations(doc, bodyLimit) {
  const { scanEnd, skippedBody } = computeScanEnd(doc, bodyLimit);
  const text = scanEnd === doc.length ? doc.toString() : doc.sliceString(0, scanEnd);
  const len = text.length;
  const ranges = [];
  let noMoreMarkers = false;
  let noMoreActions = false;

  // Jump directly between `@@` and `{{` using native indexOf instead of
  // stepping char-by-char across multi-megabyte bodies with no markers.
  let i = 0;
  let nextMarker = text.indexOf("@@", 0);
  let nextAction = text.indexOf("{{", 0);
  if (nextMarker < 0) noMoreMarkers = true;
  if (nextAction < 0) noMoreActions = true;

  while (i < len && (!noMoreMarkers || !noMoreActions)) {
    if (!noMoreMarkers && nextMarker < i) {
      nextMarker = text.indexOf("@@", i);
      if (nextMarker < 0) noMoreMarkers = true;
    }
    if (!noMoreActions && nextAction < i) {
      nextAction = text.indexOf("{{", i);
      if (nextAction < 0) noMoreActions = true;
    }
    if (noMoreMarkers && noMoreActions) break;

    const takeMarker = !noMoreMarkers && (noMoreActions || nextMarker <= nextAction);
    if (takeMarker) {
      const pos = nextMarker;
      // Count consecutive backslashes immediately before pos (since `\` only
      // escapes `\` and `@`, an odd run means the first `@` was escaped).
      let bs = 0;
      while (pos - 1 - bs >= i && text.charCodeAt(pos - 1 - bs) === 92 /* \ */) bs++;
      if ((bs & 1) === 1) {
        i = pos + 1;
        continue;
      }
      const closeEnd = findClosingMarker(text, pos + 2);
      if (closeEnd > 0) {
        ranges.push(markerMark.range(pos, closeEnd));
        i = scanFunctionChain(text, closeEnd, ranges);
        continue;
      }
      noMoreMarkers = true;
      i = pos + 2;
      continue;
    }

    const pos = nextAction;
    const closeEnd = findClosingTemplateAction(text, pos + 2);
    if (closeEnd > 0) {
      ranges.push(templateMark.range(pos, closeEnd));
      i = closeEnd;
      continue;
    }
    if (text.indexOf("}}", pos + 2) < 0) noMoreActions = true;
    i = pos + 2;
  }

  return { decorations: Decoration.set(ranges), scanEnd, skippedBody };
}

function createArmoryDecorationsField(bodyLimit) {
  return StateField.define({
    create(state) {
      return buildArmoryDecorations(state.doc, bodyLimit);
    },
    update(value, tr) {
      if (!tr.docChanged) return value;
      // Fast path: when body scanning was already skipped and every edit is
      // strictly inside the skipped body (which remains >= bodyLimit), the
      // head decorations are unchanged.
      if (value.skippedBody && Number.isFinite(bodyLimit)) {
        let minChanged = Infinity;
        tr.changes.iterChanges((fromA) => {
          if (fromA < minChanged) minChanged = fromA;
        });
        if (minChanged >= value.scanEnd && tr.state.doc.length - value.scanEnd >= bodyLimit) {
          return value;
        }
      }
      return buildArmoryDecorations(tr.state.doc, bodyLimit);
    },
    provide: (field) => EditorView.decorations.from(field, (value) => value.decorations),
  });
}

const armoryOverlayTheme = EditorView.baseTheme({
  "&light .cm-armory-marker, &light .cm-armory-marker *": {
    color: "#9a3412",
  },
  "&light .cm-armory-marker": {
    backgroundColor: "rgba(245, 158, 11, 0.18)",
    fontWeight: "600",
  },
  "&dark .cm-armory-marker, &dark .cm-armory-marker *": {
    color: "#fbbf24",
  },
  "&dark .cm-armory-marker": {
    backgroundColor: "rgba(245, 158, 11, 0.16)",
    fontWeight: "600",
  },
  "&light .cm-armory-chain, &light .cm-armory-chain *": {
    color: "#0f766e",
  },
  "&light .cm-armory-chain": {
    backgroundColor: "rgba(20, 184, 166, 0.14)",
    fontWeight: "600",
  },
  "&dark .cm-armory-chain, &dark .cm-armory-chain *": {
    color: "#2dd4bf",
  },
  "&dark .cm-armory-chain": {
    backgroundColor: "rgba(45, 212, 191, 0.14)",
    fontWeight: "600",
  },
  "&light .cm-armory-template, &light .cm-armory-template *": {
    color: "#6d28d9",
  },
  "&light .cm-armory-template": {
    backgroundColor: "rgba(139, 92, 246, 0.14)",
    fontWeight: "600",
  },
  "&dark .cm-armory-template, &dark .cm-armory-template *": {
    color: "#c084fc",
  },
  "&dark .cm-armory-template": {
    backgroundColor: "rgba(192, 132, 252, 0.16)",
    fontWeight: "600",
  },
});

const overlayCache = new Map();

/**
 * CodeMirror extensions that highlight Armory payload markers and Go template
 * syntax. When `bodyLimit` is finite, bodies at least `bodyLimit` characters
 * long skip overlay scanning while the HTTP head stays highlighted.
 */
export function armoryOverlay(bodyLimit = Infinity) {
  let cached = overlayCache.get(bodyLimit);
  if (!cached) {
    cached = [createArmoryDecorationsField(bodyLimit), armoryOverlayTheme];
    overlayCache.set(bodyLimit, cached);
  }
  return cached;
}

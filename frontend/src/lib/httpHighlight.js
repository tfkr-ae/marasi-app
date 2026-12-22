import { Language, defineLanguageFacet } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { HttpParser, bodyMetaProp, createHeadNodeSet } from "./httpHighlight/headParser.js";
import { bodyParserFor } from "./httpHighlight/bodyParsers.js";
import { BODY_PREVIEW_BYTES, parseMediaType, resolveBodyFormat } from "./httpHighlight/resolveBody.js";
import { armoryOverlay } from "./httpHighlight/armoryOverlay.js";
import { inChunks } from "./prettify/framing.js";
import { framedBodyParserFor, isMessageFraming } from "./httpHighlight/framedBodyParser.js";

/** Bodies at least this long skip body highlighting under the "auto" syntax mode. */
export const SYNTAX_AUTO_LIMIT = 75_000;

/** Whether the "auto" syntax mode colours a body of `length` characters. */
export const isShortBody = (length) => length < SYNTAX_AUTO_LIMIT;

const httpData = defineLanguageFacet();
const headNodeSet = createHeadNodeSet(httpData);

const foldTheme = EditorView.theme({
  "&.cm-editor .cm-foldPlaceholder": {
    backgroundColor: "rgba(127, 127, 127, 0.16)",
    border: "1px solid rgba(127, 127, 127, 0.28)",
    color: "inherit",
    opacity: "0.85",
    borderRadius: "0",
    padding: "0 4px",
    margin: "0 2px",
    cursor: "pointer",
  },
  "&.cm-editor .cm-foldPlaceholder:hover": {
    opacity: "1",
  },
});

function createHttpLanguage(bodyLimit, { armory = false, framed = false } = {}) {
  const nest = (node, input) => {
    if (node.name !== "Body") return null;
    const bodyLength = node.to - node.from;
    if (bodyLength <= 0 || bodyLength >= bodyLimit) return null;
    const meta = node.node.tree?.prop(bodyMetaProp);
    const contentType = meta?.contentType ?? "";
    if (framed) {
      return { parser: framedBodyParserFor(contentType) };
    }
    const previewEnd = Math.min(node.to, node.from + BODY_PREVIEW_BYTES);
    const bodyPreview = input.read(node.from, previewEnd);
    const format = resolveBodyFormat({ contentType, bodyPreview });
    const parser = bodyParserFor(format);
    return parser ? { parser } : null;
  };
  return new Language(httpData, new HttpParser(headNodeSet, nest, { armory }), [], "http");
}

const headParser = new HttpParser(headNodeSet);

/**
 * Where an HTTP message's body starts in `text`, and the format Prettify takes
 * it as, which is the one highlighting picks (`resolveBodyFormat`): { from,
 * format }. A message without a body has `from` at its end and format null.
 * The format is also null for a multipart body, and for one still in chunks
 * (prettify/framing.js), which has `chunked` set. Only the head and the ends
 * of the body are read.
 */
export function messageBody(text) {
  const body = headParser.parse(text).topNode.getChild("Body");
  if (!body) return { from: text.length, format: null };
  const { from } = body;
  if (inChunks(text.slice(0, from), text.slice(from))) return { from, format: null, chunked: true };
  const { contentType } = body.tree.prop(bodyMetaProp);
  if (parseMediaType(contentType).startsWith("multipart/")) return { from, format: null };
  const bodyPreview = text.slice(from, from + BODY_PREVIEW_BYTES);
  return { from, format: resolveBodyFormat({ contentType, bodyPreview }) };
}

const autoLanguage = createHttpLanguage(SYNTAX_AUTO_LIMIT);
const enabledLanguage = createHttpLanguage(Infinity);
const headLanguage = createHttpLanguage(0);
const autoArmoryLanguage = createHttpLanguage(SYNTAX_AUTO_LIMIT, { armory: true });
const enabledArmoryLanguage = createHttpLanguage(Infinity, { armory: true });
const autoFramedLanguage = createHttpLanguage(SYNTAX_AUTO_LIMIT, { armory: true, framed: true });
const enabledFramedLanguage = createHttpLanguage(Infinity, { armory: true, framed: true });

/**
 * Returns CodeMirror extensions for HTTP syntax highlighting under `mode`
 * ("auto" | "enabled" | "disabled" | undefined).
 *
 * - "disabled" or undefined: highlights nothing (`[]`).
 * - "auto": always highlights the HTTP head; skips body highlighting once the
 *   body reaches SYNTAX_AUTO_LIMIT (75,000 characters).
 * - "enabled": highlights both head and body regardless of length.
 *
 * When `armory` is true, adds Armory template overlay decorations (`@@...@@`
 * markers with chained functions and Go `text/template` `{{...}}` actions),
 * and when `framing` is `"grpc"`, `"grpc-web"`, or `"connect"`, parses framed
 * message-form bodies as Protobuf text form or JSON by Content-Type.
 *
 * An editor that shows a prettified text gives `shortBody`, whether the raw
 * body is under the limit (`isShortBody`), which "auto" then goes by instead
 * of the longer text it shows.
 */
export function httpHighlighting({ mode, armory = false, framing = "", shortBody = undefined } = {}) {
  const isAuto = mode === "auto";
  if (!isAuto && mode !== "enabled") return [];

  if (!armory) {
    const autoOrRaw = shortBody === undefined ? autoLanguage : shortBody ? enabledLanguage : headLanguage;
    return [isAuto ? autoOrRaw : enabledLanguage, foldTheme];
  }

  const framed = isMessageFraming(framing);
  const language = framed
    ? isAuto
      ? autoFramedLanguage
      : enabledFramedLanguage
    : isAuto
      ? autoArmoryLanguage
      : enabledArmoryLanguage;
  return [language, foldTheme, ...armoryOverlay(isAuto ? SYNTAX_AUTO_LIMIT : Infinity)];
}

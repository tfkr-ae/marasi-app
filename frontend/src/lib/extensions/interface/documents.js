// The two documents an interface runs in, as text: the app's own page in the
// interface's view, and in its sandboxed frame the interface's
// (docs/adr/2026-12-29-each-extension-interface-has-a-web-view-of-its-own.md).

import { lookCss } from "./theme.js";

/**
 * The policy of both. The inner document inherits the outer's as well as
 * having its own, so what the interface may use is allowed in both. In the
 * outer one, `frame-src 'none'` is what stops the interface's frame from
 * going anywhere. It stops requests, not every way out: a connection opened
 * ahead of time, WebRTC or a link's address can still carry data.
 */
export const POLICY = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "font-src data: blob:",
  "form-action 'none'",
  "base-uri 'none'",
  "frame-src 'none'",
  "child-src 'none'",
  "object-src 'none'",
].join("; ");

const META = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${POLICY}">`;

const script = (source, key, more = "") => `<script data-key="${key}"${more}>${source.replace(/<(?=\/script|!--)/gi, "\\x3C")}</script>`;
const inlineScript = (source) => `<script>${source.replace(/<(?=\/script|!--)/gi, "\\x3C")}</script>`;
const style = (css, more = "") => `<style${more}>${css.replace(/<(?=\/style)/gi, "\\3C ")}</style>`;
const attribute = (text) => text.replaceAll("&", "&amp;").replaceAll('"', "&quot;");

/**
 * The interface's document: its policy and the SDK, then `html` as the
 * extension wrote it. They go before all of it, rather than into its head,
 * which a comment or a script could fake. Browsers read its own doctype,
 * `<html>` and `<head>` as if nothing came before, and add the attributes of
 * its `<html>` to this one. `css` is the SDK's styles, "" for none, `editor`
 * is the opt-in CodeMirror bundle when `clients["marasi-app"].editor` is true,
 * `theme` the app's look now (theme.js), so the first paint has it, and `key`
 * a random one for each opening, which the outer document gets too.
 */
export const innerDocument = ({ html, sdk, editor = "", css = "", theme, info = null, key }) =>
  `<!doctype html><html data-m-theme="${theme.mode}">${META}${css && style(css) + style(lookCss(theme), " data-m-look")}` +
  `${editor ? inlineScript(editor) : ""}${script(sdk, key, ` data-theme="${attribute(JSON.stringify(theme))}"${info ? ` data-info="${attribute(JSON.stringify(info))}"` : ""}`)}${html}`;

/**
 * The app's page in an interface's view (relay.js), the same for every
 * interface: the interface's document is too large for some web views to load
 * a page of, so it comes over the wire. `key` is the wire's, and `background`
 * the app's own colour, for an interface that has none.
 */
export const viewDocument = ({ relay, key, background }) =>
  `<!doctype html><html style="background:${background}">${META}<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">` +
  `${style("html,body{margin:0;height:100%;overflow:hidden}iframe{display:block;width:100%;height:100%;border:0}span{position:fixed;opacity:0}")}` +
  `<body><span id="before" tabindex="0"></span><span id="after" tabindex="0"></span>${script(relay, key)}`;

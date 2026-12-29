// The two documents an interface runs in, as text: the app's own outer frame,
// and in it the interface's, both in a sandbox with an opaque origin
// (docs/adr/2026-12-28-extension-interfaces-run-in-a-double-sandboxed-frame-behind-the-apps-bridge.md).

import { lookCss } from "./theme.js";

/** What both frames may do: only scripts. No forms, windows, dialogs, downloads or way to the app's page. */
export const SANDBOX = "allow-scripts";

/**
 * The policy of both. The inner document inherits the outer's as well as
 * having its own, so what the interface may use is allowed in both. In the
 * outer one, `frame-src 'none'` is what stops the interface's frame from
 * going anywhere, the app's own pages included.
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
const style = (css, more = "") => `<style${more}>${css.replace(/<(?=\/style)/gi, "\\3C ")}</style>`;
const attribute = (text) => text.replaceAll("&", "&amp;").replaceAll('"', "&quot;");

/**
 * The interface's document: its policy and the SDK, then `html` as the
 * extension wrote it. They go before all of it, rather than into its head,
 * which a comment or a script could fake. Browsers read its own doctype,
 * `<html>` and `<head>` as if nothing came before, and add the attributes of
 * its `<html>` to this one. `css` is the SDK's styles, "" for none, `theme`
 * the app's look now (theme.js), so the first paint has it, and `key` a random
 * one for each opening, which the outer document gets too.
 */
export const innerDocument = ({ html, sdk, css = "", theme, key }) =>
  `<!doctype html><html data-m-theme="${theme.mode}">${META}${css && style(css) + style(lookCss(theme), " data-m-look")}` +
  `${script(sdk, key, ` data-theme="${attribute(JSON.stringify(theme))}"`)}${html}`;

/** The app's frame around `inner`, with `relay` to pass the port on. */
export const outerDocument = ({ inner, relay, key }) =>
  `<!doctype html>${META}${style("html,body{margin:0;height:100%;overflow:hidden}iframe{display:block;width:100%;height:100%;border:0}")}${script(relay, key)}` +
  `<iframe sandbox="${SANDBOX}" referrerpolicy="no-referrer" srcdoc="${attribute(inner)}"></iframe>`;

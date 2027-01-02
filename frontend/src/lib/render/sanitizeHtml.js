// Offline, scriptless HTML preparation for <iframe sandbox="" srcdoc>.
// Defense in depth alongside the empty sandbox attribute and injected CSP:
// strips active elements/event handlers/dangerous schemes/external subresources,
// strips CSS @import and external url(...), injects strict CSP as the very
// first child of <head>, and counts blocked scripts and external resources.

export const OFFLINE_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; frame-src 'none'; object-src 'none'; connect-src 'none'; form-action 'none'; base-uri 'none';";

const CSP_META = `<meta http-equiv="Content-Security-Policy" content="${OFFLINE_CSP}"><meta name="referrer" content="no-referrer">`;

// Active elements dropped completely (along with their inner content for container tags).
const STRIP_CONTAINER_TAGS = new Set(["script", "iframe", "object", "applet", "frameset"]);
const STRIP_VOID_OR_SELF_TAGS = new Set(["embed", "frame", "base"]);

// Attributes that carry subresource fetches if non-data:.
const RESOURCE_ATTRS = new Set(["src", "srcset", "poster", "background", "ping"]);
// Navigation / action attributes that must not hold javascript:/vbscript:/file:.
const NAV_URL_ATTRS = new Set(["href", "action", "formaction", "xlink:href", "data"]);

function isWs(c) {
  return c === 32 || (c >= 9 && c <= 13);
}

function isTagNameChar(c) {
  return (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || (c >= 48 && c <= 57) || c === 58 || c === 45;
}

function isTagNameStart(c) {
  return (c >= 97 && c <= 122) || (c >= 65 && c <= 90);
}

function matchesAsciiCI(text, at, lower) {
  const len = lower.length;
  if (at + len > text.length) return false;
  for (let k = 0; k < len; k++) {
    let c = text.charCodeAt(at + k);
    if (c >= 65 && c <= 90) c += 32;
    if (c !== lower.charCodeAt(k)) return false;
  }
  return true;
}

function decodeEntities(value) {
  const s = String(value ?? "");
  if (!s.includes("&")) return s;
  return s
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(Math.min(code, 0x10ffff)) : "";
    })
    .replace(/&#([0-9]+);?/g, (_, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(Math.min(code, 0x10ffff)) : "";
    })
    .replace(/&colon;?/gi, ":")
    .replace(/&tab;?/gi, "\t")
    .replace(/&newline;?/gi, "\n");
}

function normalizedScheme(url) {
  const raw = String(url ?? "");
  if (!raw.includes(":") && !raw.includes("&")) return "";
  // Strip ASCII control chars and whitespace before scheme inspection (HTML URL parser behavior).
  const cleaned = decodeEntities(raw).replace(/[\u0000-\u0020]+/g, "").toLowerCase();
  const match = /^([a-z][a-z0-9+.-]*):/.exec(cleaned);
  return match ? match[1] : "";
}

function isInDocumentFragment(url) {
  return String(url ?? "").trim().startsWith("#");
}

function isDangerousScheme(url) {
  const scheme = normalizedScheme(url);
  return scheme === "javascript" || scheme === "vbscript" || scheme === "file";
}

function isDataUri(url) {
  return normalizedScheme(url) === "data";
}

function isExternalOrRelativeResource(url) {
  const trimmed = String(url ?? "").trim();
  if (!trimmed || trimmed.startsWith("#")) return false;
  return !isDataUri(trimmed);
}

/**
 * Strips CSS @import rules and replaces external/relative url(...) values with
 * url("about:invalid"), preserving data: URIs. Counts each blocked external CSS
 * import or url(...) reference.
 */
export function sanitizeCss(css) {
  let blockedResources = 0;
  let out = String(css ?? "");
  if (!out.includes("@") && !out.includes("u") && !out.includes("U")) {
    return { css: out, blockedResources: 0 };
  }

  // Strip @import rules (terminated by ; or newline/EOF).
  if (out.includes("@")) {
    out = out.replace(/@import\b[^;]*(?:;|$)/gi, () => {
      blockedResources += 1;
      return "/* blocked css rule */";
    });
  }

  // Neutralize url(...) unless it is a data: URI or empty/fragment (#id).
  if (out.includes("(")) {
    out = out.replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s'"]*))\s*\)/gi, (match, dq, sq, bare) => {
      if (!isExternalOrRelativeResource(dq ?? sq ?? bare)) return match;
      blockedResources += 1;
      return 'url("about:invalid")';
    });
  }

  return { css: out, blockedResources };
}

// Attribute values come straight from raw HTML source (parseAttrs does not
// decode character references), so only double quotes need escaping when
// re-serializing inside `"..."` to avoid double-escaping entities like &amp;.
function escapeAttr(value) {
  return value.includes('"') ? value.replace(/"/g, "&quot;") : value;
}

// Parse attributes directly from `input[from..end)` without slicing `raw` or running per-char regexes.
function parseAttrsIn(input, from, end) {
  const attrs = [];
  let i = from;
  let allDoubleQuotedClean = true;
  while (i < end) {
    while (i < end) {
      const c = input.charCodeAt(i);
      if (isWs(c) || c === 47) i++;
      else break;
    }
    if (i >= end) break;
    const nameStart = i;
    while (i < end) {
      const c = input.charCodeAt(i);
      if (isWs(c) || c === 61 || c === 47 || c === 62) break;
      i++;
    }
    if (i === nameStart) {
      i++;
      continue;
    }
    const name = input.slice(nameStart, i);
    while (i < end && isWs(input.charCodeAt(i))) i++;
    let hasValue = false;
    let value = "";
    if (i < end && input.charCodeAt(i) === 61) { // '='
      hasValue = true;
      i++;
      while (i < end && isWs(input.charCodeAt(i))) i++;
      if (i < end && (input.charCodeAt(i) === 34 || input.charCodeAt(i) === 39)) {
        const q = input.charCodeAt(i++);
        if (q !== 34) allDoubleQuotedClean = false;
        const valStart = i;
        while (i < end && input.charCodeAt(i) !== q) i++;
        value = input.slice(valStart, i);
        if (i < end && input.charCodeAt(i) === q) i++;
      } else {
        allDoubleQuotedClean = false;
        const valStart = i;
        while (i < end) {
          const c = input.charCodeAt(i);
          if (isWs(c) || c === 62) break;
          i++;
        }
        value = input.slice(valStart, i);
      }
    }
    attrs.push({ name, lower: name.toLowerCase(), hasValue, value });
  }
  attrs.cleanVerbatim = allDoubleQuotedClean;
  return attrs;
}

// Find the end `>` of a tag starting at `<` (respecting quoted attribute values).
function findTagEnd(html, start) {
  const n = html.length;
  for (let i = start + 1; i < n; i++) {
    const c = html.charCodeAt(i);
    if (c === 62) return i;
    if (c === 34 || c === 39) {
      const q = c;
      i++;
      const fast = i + 64 < n ? i + 64 : n;
      while (i < fast && html.charCodeAt(i) !== q) i++;
      if (i === fast && i < n) {
        i = html.indexOf(q === 34 ? '"' : "'", i);
        if (i < 0) return -1;
      } else if (i >= n) {
        return -1;
      }
    }
  }
  return -1;
}

// Find matching closing tag `</tagName ...>` case-insensitively without compiling a RegExp.
function findCloseTag(html, from, tagName) {
  const n = html.length;
  const len = tagName.length;
  let p = from;
  while (p < n) {
    const idx = html.indexOf("</", p);
    if (idx < 0) return null;
    const afterName = idx + 2 + len;
    if (afterName <= n && matchesAsciiCI(html, idx + 2, tagName)) {
      const next = afterName < n ? html.charCodeAt(afterName) : 62;
      // `\b`: next char must not be ASCII word char [A-Za-z0-9_].
      const isWord =
        (next >= 97 && next <= 122) || (next >= 65 && next <= 90) || (next >= 48 && next <= 57) || next === 95;
      if (!isWord) {
        const gt = html.indexOf(">", afterName);
        if (gt < 0) return null;
        return { start: idx, end: gt + 1 };
      }
    }
    p = idx + 2;
  }
  return null;
}

function serializeTag(name, attrs, selfClosing) {
  if (attrs.length === 0) return selfClosing ? `<${name} />` : `<${name}>`;
  let s = `<${name}`;
  for (let i = 0; i < attrs.length; i++) {
    const attr = attrs[i];
    if (attr.hasValue) s += ` ${attr.name}="${escapeAttr(attr.value)}"`;
    else s += ` ${attr.name}`;
  }
  return selfClosing ? `${s} />` : `${s}>`;
}

function injectCspHead(html) {
  const headOpen = /<head\b[^>]*>/i.exec(html);
  if (headOpen) {
    const at = headOpen.index + headOpen[0].length;
    return `${html.slice(0, at)}${CSP_META}${html.slice(at)}`;
  }
  const htmlOpen = /<html\b[^>]*>/i.exec(html);
  if (htmlOpen) {
    const at = htmlOpen.index + htmlOpen[0].length;
    return `${html.slice(0, at)}<head>${CSP_META}</head>${html.slice(at)}`;
  }
  const doctype = /^\s*<!doctype\b[^>]*>/i.exec(html);
  if (doctype) {
    const at = doctype.index + doctype[0].length;
    return `${html.slice(0, at)}<html><head>${CSP_META}</head>${html.slice(at)}</html>`;
  }
  return `<!doctype html><html><head>${CSP_META}</head><body>${html}</body></html>`;
}

// Secondary browser-DOM defense-in-depth check when DOMParser is available.
function hardenWithDomParser(html) {
  if (typeof DOMParser === "undefined") return html;
  try {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const forbidden = doc.querySelectorAll("script, iframe, frame, frameset, object, embed, applet, base");
    for (const el of forbidden) el.remove();

    for (const meta of doc.querySelectorAll("meta[http-equiv]")) {
      const equiv = (meta.getAttribute("http-equiv") ?? "").trim().toLowerCase();
      if (equiv === "refresh" || equiv === "content-security-policy" || equiv === "set-cookie") {
        meta.remove();
      }
    }

    for (const link of doc.querySelectorAll("link")) {
      const href = link.getAttribute("href");
      if (href && isExternalOrRelativeResource(href)) link.remove();
    }

    for (const el of doc.querySelectorAll("*")) {
      for (const attr of [...el.attributes]) {
        const lower = attr.name.toLowerCase();
        if (lower.startsWith("on")) {
          el.removeAttribute(attr.name);
          continue;
        }
        if (RESOURCE_ATTRS.has(lower) && isExternalOrRelativeResource(attr.value)) {
          el.removeAttribute(attr.name);
          continue;
        }
        if (NAV_URL_ATTRS.has(lower)) {
          if (isDangerousScheme(attr.value) || (el.tagName.toLowerCase() !== "link" && !isInDocumentFragment(attr.value))) {
            el.removeAttribute(attr.name);
            continue;
          }
        }
        if (lower === "style") {
          const { css } = sanitizeCss(attr.value);
          el.setAttribute("style", css);
        }
      }
    }

    for (const styleEl of doc.querySelectorAll("style")) {
      const { css } = sanitizeCss(styleEl.textContent ?? "");
      styleEl.textContent = css;
    }

    const head = doc.head;
    const refMeta = doc.createElement("meta");
    refMeta.setAttribute("name", "referrer");
    refMeta.setAttribute("content", "no-referrer");
    head.insertBefore(refMeta, head.firstChild);

    const cspMeta = doc.createElement("meta");
    cspMeta.setAttribute("http-equiv", "Content-Security-Policy");
    cspMeta.setAttribute("content", OFFLINE_CSP);
    head.insertBefore(cspMeta, head.firstChild);

    return `<!doctype html>\n${doc.documentElement.outerHTML}`;
  } catch {
    return html;
  }
}

/**
 * Prepares untrusted HTML for offline, scriptless rendering inside
 * `<iframe sandbox="" referrerpolicy="no-referrer" srcdoc={...}>`.
 * Returns `{ srcdoc, blockedScripts, blockedResources }`.
 */
export function prepareOfflineHtml(html) {
  const input = String(html ?? "");
  const n = input.length;
  let blockedScripts = 0;
  let blockedResources = 0;
  const out = [];
  let copied = 0;
  let i = 0;

  while (i < n) {
    let lt = i;
    const fast = lt + 48 < n ? lt + 48 : n;
    while (lt < fast && input.charCodeAt(lt) !== 60) lt++;
    if (lt === fast && lt < n) lt = input.indexOf("<", lt);
    if (lt < 0 || lt >= n) break;

    const c1 = lt + 1 < n ? input.charCodeAt(lt + 1) : 0;

    // HTML comments
    if (c1 === 33 && lt + 3 < n && input.charCodeAt(lt + 2) === 45 && input.charCodeAt(lt + 3) === 45) {
      const end = input.indexOf("-->", lt + 4);
      if (end < 0) break;
      i = end + 3;
      continue;
    }

    // Doctype / declarations / processing instructions
    if (c1 === 33 || c1 === 63) {
      const gt = input.indexOf(">", lt + 2);
      if (gt < 0) break;
      i = gt + 1;
      continue;
    }

    const gt = findTagEnd(input, lt);
    if (gt < 0) break;

    // Trim whitespace inside `< ... >` without allocating substrings.
    let tStart = lt + 1;
    let tEnd = gt;
    while (tStart < tEnd && isWs(input.charCodeAt(tStart))) tStart++;
    while (tEnd > tStart && isWs(input.charCodeAt(tEnd - 1))) tEnd--;
    if (tStart >= tEnd) {
      i = gt + 1;
      continue;
    }

    // Closing tag `</name>`
    if (input.charCodeAt(tStart) === 47) {
      let cs = tStart + 1;
      while (cs < tEnd && isWs(input.charCodeAt(cs))) cs++;
      let ce = cs;
      while (ce < tEnd && !isWs(input.charCodeAt(ce))) ce++;
      const closeName = input.slice(cs, ce).toLowerCase();
      if (STRIP_CONTAINER_TAGS.has(closeName) || STRIP_VOID_OR_SELF_TAGS.has(closeName)) {
        if (lt > copied) out.push(input.slice(copied, lt));
        copied = gt + 1;
      }
      i = gt + 1;
      continue;
    }

    if (!isTagNameStart(input.charCodeAt(tStart))) {
      i = lt + 1;
      continue;
    }

    let nameEnd = tStart + 1;
    while (nameEnd < tEnd && isTagNameChar(input.charCodeAt(nameEnd))) nameEnd++;
    const tagName = input.slice(tStart, nameEnd);
    const lower = tagName.toLowerCase();
    const selfClosing = tEnd > nameEnd && input.charCodeAt(tEnd - 1) === 47;
    const attrEnd = selfClosing ? tEnd - 1 : tEnd;

    // Strip container active tags (script, iframe, object, applet, frameset)
    if (STRIP_CONTAINER_TAGS.has(lower)) {
      blockedScripts += 1;
      if (lt > copied) out.push(input.slice(copied, lt));
      if (selfClosing) {
        i = gt + 1;
      } else {
        const close = findCloseTag(input, gt + 1, lower);
        i = close ? close.end : n;
      }
      copied = i;
      continue;
    }

    // Strip void/self active tags (embed, frame, base)
    if (STRIP_VOID_OR_SELF_TAGS.has(lower)) {
      if (lower !== "base") blockedScripts += 1;
      if (lt > copied) out.push(input.slice(copied, lt));
      i = gt + 1;
      copied = i;
      continue;
    }

    // Fast path for attribute-free non-style tags (e.g. `<h2>`, `<p>`, `<b>`, `<ul>`, `<li>`, `<div>`):
    // keep original span verbatim with zero allocation.
    let attrStart = nameEnd;
    while (attrStart < attrEnd && isWs(input.charCodeAt(attrStart))) attrStart++;
    if (attrStart >= attrEnd && lower !== "style") {
      i = gt + 1;
      continue;
    }

    const attrs = attrStart < attrEnd ? parseAttrsIn(input, attrStart, attrEnd) : [];

    // Strip <meta http-equiv="refresh" | "content-security-policy" | "set-cookie">
    if (lower === "meta") {
      const equivAttr = attrs.find((a) => a.lower === "http-equiv");
      if (equivAttr) {
        const equiv = equivAttr.value.trim().toLowerCase();
        if (equiv === "refresh") {
          blockedScripts += 1;
          if (lt > copied) out.push(input.slice(copied, lt));
          i = gt + 1;
          copied = i;
          continue;
        }
        if (equiv === "content-security-policy" || equiv === "set-cookie") {
          if (lt > copied) out.push(input.slice(copied, lt));
          i = gt + 1;
          copied = i;
          continue;
        }
      }
    }

    // Strip external <link href="..."> (stylesheets, preloads, icons, etc.)
    if (lower === "link") {
      const hrefAttr = attrs.find((a) => a.lower === "href");
      if (hrefAttr && isExternalOrRelativeResource(hrefAttr.value)) {
        blockedResources += 1;
        if (lt > copied) out.push(input.slice(copied, lt));
        i = gt + 1;
        copied = i;
        continue;
      }
    }

    // Sanitize attributes on kept tags
    let modified = !attrs.cleanVerbatim;
    const keptAttrs = [];
    for (let a = 0; a < attrs.length; a++) {
      const attr = attrs[a];
      const al = attr.lower;
      if (al.charCodeAt(0) === 111 && al.charCodeAt(1) === 110) { // startsWith("on")
        blockedScripts += 1;
        modified = true;
        continue;
      }
      if (RESOURCE_ATTRS.has(al)) {
        if (isDangerousScheme(attr.value)) {
          blockedScripts += 1;
          modified = true;
          continue;
        }
        if (isExternalOrRelativeResource(attr.value)) {
          blockedResources += 1;
          modified = true;
          continue;
        }
      }
      if (NAV_URL_ATTRS.has(al)) {
        if (isDangerousScheme(attr.value)) {
          blockedScripts += 1;
          modified = true;
          continue;
        }
        if (lower !== "link" && !isInDocumentFragment(attr.value)) {
          modified = true;
          continue;
        }
      }
      if (al === "style") {
        const cleaned = sanitizeCss(attr.value);
        blockedResources += cleaned.blockedResources;
        if (cleaned.css !== attr.value) {
          modified = true;
          keptAttrs.push({ ...attr, value: cleaned.css });
          continue;
        }
      }
      keptAttrs.push(attr);
    }

    // Handle <style>...</style>
    if (lower === "style" && !selfClosing) {
      const close = findCloseTag(input, gt + 1, "style");
      const cssEnd = close ? close.start : n;
      const cssBody = input.slice(gt + 1, cssEnd);
      const cleaned = sanitizeCss(cssBody);
      blockedResources += cleaned.blockedResources;
      if (modified || cleaned.css !== cssBody || !close) {
        if (lt > copied) out.push(input.slice(copied, lt));
        out.push(serializeTag(tagName, keptAttrs, false), cleaned.css, "</style>");
        copied = close ? close.end : n;
      }
      i = close ? close.end : n;
      continue;
    }

    if (modified) {
      if (lt > copied) out.push(input.slice(copied, lt));
      out.push(serializeTag(tagName, keptAttrs, selfClosing));
      copied = gt + 1;
    }
    i = gt + 1;
  }

  let body;
  if (copied === 0) {
    body = input;
  } else {
    if (copied < n) out.push(input.slice(copied));
    body = out.join("");
  }

  const withCsp = injectCspHead(body);
  const srcdoc = hardenWithDomParser(withCsp);
  return { srcdoc, blockedScripts, blockedResources };
}

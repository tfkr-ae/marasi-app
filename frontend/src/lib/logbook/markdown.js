// Pure, offline-safe GitHub Flavored Markdown rendering for Logbook text
// fields (finding Writeup, Treatment plan, test case Note, and retest notes).
// Uses marked with a custom renderer that escapes all raw HTML to literal
// visible text, blocks non-http(s) external links and all remote images, and
// resolves record-scoped artifact:<id> references without touching the DOM.
import { Marked } from "marked";
import { escapeHtml } from "../escapeHtml.js";
import { previewOf } from "./artifacts.js";

const VALID_ALIGNS = new Set(["left", "center", "right"]);
const SAFE_LANG = /^[a-zA-Z0-9_+-]+$/;
const MAX_URL_LENGTH = 8192;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
const ARTIFACT_URI = /^artifact:([^\s]+)$/i;

/**
 * Parses an `artifact:<id>` URI and returns `<id>`, or `null` otherwise.
 */
export function parseArtifactUri(href) {
  if (typeof href !== "string") return null;
  const trimmed = href.trim();
  if (!trimmed || CONTROL_CHARS.test(trimmed)) return null;
  const match = ARTIFACT_URI.exec(trimmed);
  return match ? match[1] : null;
}

/**
 * Formats a Markdown reference to `artifact`: `![filename](artifact:<id>)` for
 * images, `[filename](artifact:<id>)` for other files.
 */
export function artifactMarkdown(artifact) {
  if (!artifact || artifact.ID == null) return "";
  const label = String(artifact.Filename ?? "")
    .replace(/[\r\n]+/g, " ")
    .trim()
    .replace(/[[\]]/g, "\\$&");
  const prefix = previewOf(artifact) === "image" ? "!" : "";
  return `${prefix}[${label || "artifact"}](artifact:${artifact.ID})`;
}

const safeBlobUrl = (value) =>
  typeof value === "string" && value.startsWith("blob:") && !CONTROL_CHARS.test(value) ? value : null;

const lookupUrl = (urls, id) => {
  if (!urls) return undefined;
  return urls instanceof Map ? urls.get(id) : Object.hasOwn(urls, id) ? urls[id] : undefined;
};

/**
 * Returns a normalized `http://` or `https://` URL string, or `null` for any
 * other scheme, relative path, control character, or malformed URL.
 */
export function safeExternalUrl(href) {
  if (typeof href !== "string") return null;
  const trimmed = href.trim();
  if (!trimmed || trimmed.length > MAX_URL_LENGTH || CONTROL_CHARS.test(trimmed)) return null;
  if (!/^https?:\/\//i.test(trimmed) || !URL.canParse(trimmed)) return null;
  const parsed = new URL(trimmed);
  if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || !parsed.hostname) return null;
  return parsed.href.length <= MAX_URL_LENGTH ? parsed.href : null;
}

const titleAttr = (title) => (title ? ` title="${escapeHtml(title)}"` : "");

function missingArtifactHtml(id, labelText) {
  const clean = String(labelText ?? "").trim();
  const suffix = clean && clean.toLowerCase() !== `artifact:${id.toLowerCase()}` ? `: ${escapeHtml(clean)}` : "";
  return `<span class="md-artifact-missing" data-artifact-missing="${escapeHtml(id)}" title="Missing artifact">Missing artifact${suffix}</span>`;
}

function artifactLinkHtml(artifact, contentHtml, title, inLink) {
  const id = String(artifact.ID);
  const kind = previewOf(artifact);
  const tip = title || artifact.Filename || "Open artifact";
  const body = contentHtml || escapeHtml(artifact.Filename || "Artifact");
  if (inLink) return `<span class="md-artifact-link" data-artifact-kind="${escapeHtml(kind)}">${body}</span>`;
  return `<button type="button" class="md-artifact-link" data-artifact-link="${escapeHtml(id)}" data-artifact-kind="${escapeHtml(kind)}" title="${escapeHtml(tip)}">${body}</button>`;
}

let activeContext = null;

const md = new Marked({ gfm: true, breaks: true, async: false });
md.use({
  renderer: {
    code({ text, lang }) {
      const token = (lang || "").trim().split(/\s+/)[0] ?? "";
      const cls = SAFE_LANG.test(token) ? ` class="language-${escapeHtml(token)}"` : "";
      const body = text ? `${text.replace(/\n$/, "")}\n` : "";
      return `<pre><code${cls}>${escapeHtml(body)}</code></pre>\n`;
    },

    codespan({ text }) {
      return `<code>${escapeHtml(text)}</code>`;
    },

    html({ text, block }) {
      const normalized = String(text ?? "").replace(/\r\n?/g, "\n");
      if (!block) return escapeHtml(normalized);
      const body = escapeHtml(normalized.replace(/\n$/, "")).replaceAll("\n", "<br>");
      return `<p>${body}</p>\n`;
    },

    checkbox({ checked }) {
      return `<input type="checkbox" disabled${checked ? " checked" : ""} class="md-checkbox"> `;
    },

    tablecell(cell) {
      const content = this.parser.parseInline(cell.tokens);
      const tag = cell.header ? "th" : "td";
      const align = VALID_ALIGNS.has(cell.align) ? ` align="${cell.align}"` : "";
      return `<${tag}${align}>${content}</${tag}>\n`;
    },

    link({ href, title, text, tokens, autolink }) {
      const ctx = activeContext;
      const artifactId = parseArtifactUri(href);
      if (artifactId !== null) {
        const artifact = ctx.artifactsById.get(artifactId);
        if (!artifact) return missingArtifactHtml(artifactId, text);
        const prevInLink = ctx.inLink;
        ctx.inLink = true;
        let label;
        try {
          label = autolink ? escapeHtml(artifact.Filename || text) : this.parser.parseInline(tokens);
        } finally {
          ctx.inLink = prevInLink;
        }
        return artifactLinkHtml(artifact, label, title, prevInLink);
      }
      const prevInLink = ctx.inLink;
      ctx.inLink = true;
      let label;
      try {
        label = autolink ? escapeHtml(text) : this.parser.parseInline(tokens);
      } finally {
        ctx.inLink = prevInLink;
      }
      const external = safeExternalUrl(href);
      if (external) {
        const escaped = escapeHtml(external);
        return `<a href="${escaped}" data-external-link="${escaped}" rel="noopener noreferrer"${titleAttr(title)}>${label}</a>`;
      }
      return `<span class="md-blocked-link">${label}</span>`;
    },

    image({ href, title, text }) {
      const alt = String(text ?? "").trim();
      const artifactId = parseArtifactUri(href);
      if (artifactId !== null) {
        const ctx = activeContext;
        const artifact = ctx.artifactsById.get(artifactId);
        if (!artifact) return missingArtifactHtml(artifactId, alt);
        if (previewOf(artifact) !== "image") {
          return artifactLinkHtml(artifact, escapeHtml(alt || artifact.Filename || "Artifact"), title, ctx.inLink);
        }
        const id = String(artifact.ID);
        if (!ctx.imageIdSet.has(id)) {
          ctx.imageIdSet.add(id);
          ctx.imageArtifactIds.push(id);
        }
        const label = alt || artifact.Filename || "Artifact image";
        const rawUrl = lookupUrl(ctx.artifactUrls, id);
        if (rawUrl === null) {
          return `<span class="md-artifact-image-wrap md-artifact-image-error" data-artifact-image="${escapeHtml(id)}">Could not load ${escapeHtml(label)}</span>`;
        }
        const blob = safeBlobUrl(rawUrl);
        if (!blob) {
          return `<span class="md-artifact-image-wrap md-artifact-image-loading" data-artifact-image="${escapeHtml(id)}">Loading ${escapeHtml(label)}…</span>`;
        }
        const img = `<img src="${escapeHtml(blob)}" alt="${escapeHtml(label)}" class="md-artifact-image" loading="lazy" decoding="async">`;
        if (ctx.inLink) {
          return `<span class="md-artifact-image-wrap" data-artifact-image="${escapeHtml(id)}">${img}</span>`;
        }
        const tip = title || label;
        const caption = alt ? `<span class="md-artifact-caption">${escapeHtml(alt)}</span>` : "";
        return `<span class="md-artifact-image-wrap" data-artifact-image="${escapeHtml(id)}"><button type="button" class="md-artifact-image-btn" data-artifact-inspect="${escapeHtml(id)}" title="${escapeHtml(tip)}">${img}</button>${caption}</span>`;
      }
      const external = safeExternalUrl(href);
      if (external) {
        const label = `[Image: ${escapeHtml(alt || external)}]`;
        if (activeContext.inLink) return `<span class="md-remote-image" data-remote-image="true">${label}</span>`;
        const escaped = escapeHtml(external);
        return `<a href="${escaped}" class="md-remote-image" data-external-link="${escaped}" data-remote-image="true" rel="noopener noreferrer"${titleAttr(title)}>${label}</a>`;
      }
      return `<span class="md-blocked-image" data-blocked-image="true">[Image: ${escapeHtml(alt || "blocked")}]</span>`;
    },

    text(token) {
      if ("tokens" in token && token.tokens) return this.parser.parseInline(token.tokens);
      return escapeHtml(token.text);
    },
  },
});

/**
 * Renders GFM `source` with `breaks: true` to strictly offline-safe HTML.
 * Resolves `artifact:<id>` strictly against `artifacts` (the current record's
 * own Artifacts array) using pre-loaded `blob:` URLs from `artifactUrls`.
 * Returns `{ html, imageArtifactIds }`.
 */
export function renderMarkdown(source, { artifacts = [], artifactUrls = null } = {}) {
  const text = String(source ?? "");
  if (!text.trim()) return { html: "", imageArtifactIds: [] };
  const artifactsById = new Map();
  for (const artifact of artifacts ?? []) {
    if (artifact && artifact.ID != null) artifactsById.set(String(artifact.ID), artifact);
  }
  const prev = activeContext;
  const ctx = {
    inLink: false,
    artifactsById,
    artifactUrls,
    imageIdSet: new Set(),
    imageArtifactIds: [],
  };
  activeContext = ctx;
  try {
    const html = /** @type {string} */ (md.parse(text));
    return { html, imageArtifactIds: ctx.imageArtifactIds };
  } finally {
    activeContext = prev;
  }
}

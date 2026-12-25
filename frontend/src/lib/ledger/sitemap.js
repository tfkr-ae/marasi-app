// The sitemap dock's query terms and labels. Choosing a node narrows the
// query with `sitemap = "<node name>"`; the eye-off button adds
// `sitemap != "<node name>"`. Node names are Marasi's canonical paths
// (marasi docs/adr/2026-10-14-sitemap-is-stored-by-node-and-content-type.md), such as https://api.acme.test/v2/users/{int}.
//
// Plain module: no Svelte component dependencies.
import { appendToQuery, hasQueryTerm, queryWords, removeWords, toggleQueryTerm } from "../ledgerQueryFields.js";

/** The segments Marasi collapses ids into; the dock shows them in italics. */
const PLACEHOLDERS = new Set(["{uuid}", "{int}", "{hash}"]);

export function isPlaceholder(segment) {
  return PLACEHOLDERS.has(segment);
}

function quote(name) {
  return `"${name.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/** The term that narrows the query to a node and everything under it. */
export function sitemapTerm(name) {
  return `sitemap = ${quote(name)}`;
}

/** The term that leaves a node and everything under it out of the query. */
export function sitemapExcludeTerm(name) {
  return `sitemap != ${quote(name)}`;
}

const TERM = /^sitemap="((?:[^"\\]|\\.)*)"$/;

// The `sitemap = "…"` terms that stand on their own in the query: outside
// parentheses, not negated and not joined by OR. A term may be written as
// one to three words (`sitemap="x"`, `sitemap = "x"`). Each is
// { name, first, last }, as word indexes.
function sitemapTerms(words) {
  const terms = [];
  for (let i = 0; i < words.length; i++) {
    if (words[i].depth !== 0 || !words[i].text.startsWith("sitemap")) continue;
    let joined = "";
    for (let j = i; j < Math.min(i + 3, words.length) && words[j].depth === 0; j++) {
      joined += words[j].text;
      const match = joined.match(TERM);
      if (!match) continue;
      const before = words[i - 1]?.text;
      const after = words[j + 1]?.text;
      if (before !== "NOT" && before !== "OR" && after !== "OR") {
        terms.push({ name: match[1].replace(/\\(.)/g, "$1"), first: i, last: j });
      }
      i = j;
      break;
    }
  }
  return terms;
}

/** The node the query narrows to with its own `sitemap = "…"` term, or null. */
export function activeSitemapNode(text) {
  return sitemapTerms(queryWords(text ?? ""))[0]?.name ?? null;
}

/**
 * The query after choosing a node: any earlier `sitemap = "…"` term is
 * replaced by the node's, and choosing the active node again removes it.
 * Choosing a node the query leaves out shows it again instead.
 */
export function chooseSitemapNode(text, name) {
  if (isSitemapExcluded(text, name)) return excludeSitemapNode(text, name);
  const wasActive = activeSitemapNode(text) === name;
  let rest = text;
  for (;;) {
    const words = queryWords(rest);
    const [term] = sitemapTerms(words);
    if (!term) break;
    rest = removeWords(rest, words, term.first, term.last);
  }
  return wasActive ? rest : appendToQuery(rest.trimEnd(), sitemapTerm(name));
}

/** True when the query leaves the node out with its own `sitemap != "<name>"` term. */
export function isSitemapExcluded(text, name) {
  return hasQueryTerm(text ?? "", sitemapExcludeTerm(name));
}

/**
 * The query after the node's eye button: `sitemap != "<name>"` added, or,
 * when the query has it already, removed, so a second click shows the node
 * again.
 */
export function excludeSitemapNode(text, name) {
  return toggleQueryTerm(text, sitemapExcludeTerm(name));
}

/** The collapsed strip's label: the active node without its scheme. */
export function stripLabel(name) {
  return name ? name.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "") : "Sitemap";
}

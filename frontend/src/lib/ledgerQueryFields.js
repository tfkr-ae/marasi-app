// The fields a ledger query can name, shown by the "?" toggle beside the query
// box and offered as its suggestions. Hard-coded to match marasi's traffic query grammar
// (marasi db/traffic_query.go): update it when that grammar changes.
//
// Plain module: no Svelte component dependencies.

/** How bare text and the boolean operators work, shown above the fields. */
export const QUERY_PREAMBLE =
  "Bare text, for example eyJhbGci, matches pairs that contain it in any text part: request, response, note, metadata, " +
  "a linked finding or test case, or the pair's WebSocket or stream messages. " +
  "Text terms need 3 or more characters. " +
  "Combine conditions with AND, OR, NOT, - and parentheses; a space between them means AND. " +
  "Quote a UUID wherever a field takes one.";

// A streamed direction's message framings (GLOSSARY Message framing), then
// "*" for any.
const FRAMING_VALUES = ['"grpc"', '"grpc-web"', '"connect"', '"sse"', '"ndjson"', '"*"'];

// A finding's severities, as Marasi stores them (any case matches).
const SEVERITY_VALUES = ['"Critical"', '"High"', '"Medium"', '"Low"', '"Informational"'];

/**
 * One entry per field: its name, the operators it accepts, an example that
 * can be inserted into the query box, and one line of help. `values`, when
 * present, lists the values the query box suggests after an operator; without
 * it, the example's value is suggested after the example's operator.
 */
export const QUERY_FIELDS = [
  { name: "id", ops: ["=", "!="], example: 'id = "01937f5d-351a-7e68-936d-61a7a25661a3"', values: { "=": [], "!=": [] }, help: 'The pair\'s id, a quoted UUID: id = "<uuid>" for one pair, id != "<uuid>" for every other. Any case.' },
  { name: "number", ops: ["=", "!=", "<", "<=", ">", ">="], example: "number = 10", help: "The pair number, a whole number. It follows capture order and never changes." },
  { name: "host", ops: ["=", "!="], example: 'host = "*.acme.test"', help: "Exact case. * at the start or end is a wildcard." },
  { name: "method", ops: ["=", "!="], example: 'method = "POST"', help: "Any case. * at the start or end is a wildcard." },
  { name: "scheme", ops: ["=", "!="], example: 'scheme = "https"', help: "Exact case. * at the start or end is a wildcard." },
  { name: "path", ops: ["=", "!="], example: 'path = "/api/*"', help: "Exact case. * at the start or end is a wildcard." },
  { name: "content_type", ops: ["=", "!="], example: 'content_type = "application/json*"', help: "Exact case. * at the start or end is a wildcard. In-flight pairs have none." },
  { name: "status_code", ops: ["=", "!=", "<", "<=", ">", ">=", ":"], example: "status_code >= 500", values: { ":": ["*"] }, help: "Whole number. status_code:* for pairs with a response, NOT status_code:* for in-flight pairs.", regexHelp: 'Matches the code\'s digits, anywhere unless anchored: regex(status_code, "^(401|403|5\\\\d\\\\d)$") for 401, 403 and any 5xx; "4" also matches 204. In-flight pairs never match.' },
  { name: "grpc_status", ops: ["=", "!=", "<", "<=", ">", ">="], example: "grpc_status != 0", help: "The grpc-status a gRPC or gRPC-Web response ended with, a whole number. Other pairs have none and match no comparison, != included." },
  { name: "requested_at", ops: ["=", "!=", "<", "<=", ">", ">="], example: 'requested_at > "2026-10-09T10:00:00Z"', help: "RFC 3339 timestamp." },
  { name: "responded_at", ops: ["=", "!=", "<", "<=", ">", ">="], example: 'responded_at < "2026-10-09T10:00:00Z"', help: "RFC 3339 timestamp." },
  { name: "client_protocol", ops: ["=", "!="], example: 'client_protocol = "h2"', values: { "=": ['"h2"', '"http/1.1"'], "!=": ['"h2"', '"http/1.1"'] }, help: 'The protocol between the client and Marasi: "http/1.1" or "h2".' },
  { name: "origin_protocol", ops: ["=", "!="], example: 'origin_protocol = "http/1.1"', values: { "=": ['"h2"', '"http/1.1"'], "!=": ['"h2"', '"http/1.1"'] }, help: 'The protocol between Marasi and the origin. It differs from client_protocol only when Marasi translated the pair.' },
  { name: "upstream_proxy", ops: ["=", "!="], example: 'upstream_proxy = "burp"', help: 'The upstream proxy that carried the pair, by name; upstream_proxy = "" for pairs sent directly. Pairs with no response yet match neither.' },
  { name: "length", ops: ["=", "!=", "<", "<=", ">", ">="], example: "length > 100000", help: "Response size in bytes, a whole number. Pairs with no response have no length." },
  { name: "metadata.<key>", ops: ["=", "!=", ":"], example: 'metadata.extension = "workshop"', values: { ":": ["*"] }, help: "The value at that key, a dotted path: a string, number, true, false or null. metadata.<key>:* for pairs that have the key." },
  { name: "highlight", ops: ["=", "!=", ":"], example: "highlight = 1", values: { ":": ["*"] }, help: "Highlight colour, 1 to 8. highlight:* for any highlighted pair." },
  { name: "sitemap", ops: ["=", "!="], example: 'sitemap = "https://api.acme.test/v2"', help: 'A sitemap node and everything under it, quoted; != for pairs outside it.' },
  {
    name: "in_scope",
    ops: ["=", "!="],
    example: "in_scope = true",
    values: { "=": ["true", "false"], "!=": ["true", "false"] },
    help: "Whether the pair is in scope under the live scope: in_scope or in_scope = true for in-scope pairs, NOT in_scope or in_scope = false for out-of-scope pairs.",
  },
  { name: "launchpad", ops: ["=", "!=", ":"], example: "launchpad:*", values: { "=": [], "!=": [] }, help: 'Launchpad membership: launchpad = "<uuid>" for one launchpad, launchpad != "<uuid>" for pairs outside it, launchpad:* for pairs in any launchpad.' },
  { name: "finding", ops: ["=", "!=", ":"], example: 'finding:"IDOR"', values: { ":": ['"IDOR"', "*"], "=": [], "!=": [] }, help: 'Linked findings. finding:"text" searches their title, writeup, treatment plan and CVSS vector, ignoring case, with no 3-character minimum. finding:* for pairs linked to any finding, finding = "<uuid>" for one finding.' },
  { name: "finding.severity", ops: ["=", "!="], example: 'finding.severity = "high"', values: { "=": SEVERITY_VALUES, "!=": SEVERITY_VALUES }, help: "A linked finding's severity, any case. * at the start or end is a wildcard." },
  { name: "finding.cvss_score", ops: ["=", "!=", "<", "<=", ">", ">="], example: "finding.cvss_score >= 7.0", help: "A linked finding's CVSS score, a whole or decimal number." },
  { name: "test_case", ops: ["=", "!=", ":"], example: 'test_case:"login"', values: { ":": ['"login"', "*"], "=": [], "!=": [] }, help: 'Linked test cases. test_case:"text" searches their title, description, category, tags and note, ignoring case, with no 3-character minimum. test_case:* for pairs linked to any test case, test_case = "<uuid>" for one test case.' },
  { name: "test_case.category", ops: ["=", "!="], example: 'test_case.category = "Authentication"', help: "A linked test case's category. Exact case. * at the start or end is a wildcard." },
  { name: "test_case.tags", ops: [":"], example: 'test_case.tags:"owasp"', values: { ":": ['"owasp"', "*"] }, help: "A tag on a linked test case, any case. test_case.tags:* for pairs linked to a test case with any tag." },
  { name: "websocket", ops: ["=", "!=", ":"], example: "websocket:*", values: { ":": ["*"], "=": [], "!=": [] }, help: 'websocket:* for pairs that upgraded to a WebSocket connection; websocket = "<uuid>" for the pair of one connection.' },
  { name: "websocket_message", ops: [":"], example: 'websocket_message:"token"', values: { ":": ['"token"', "*"] }, help: "Contains, ignoring case, in the payload or metadata of any of the pair's WebSocket messages. Opaque binary payloads never match. websocket_message:* for connections with any message." },
  { name: "stream_message", ops: [":"], example: 'stream_message:"user_id"', values: { ":": ['"user_id"', "*"] }, help: "Contains, ignoring case, in the payload or metadata of any of the pair's stream messages; protobuf messages are searched in their text form. stream_message:* for streamed pairs with any message." },
  { name: "streamed", ops: [":"], example: "streamed:*", values: { ":": ["*"] }, help: "streamed:* for streamed pairs (gRPC, gRPC-Web, Connect, SSE, NDJSON), NOT streamed:* for every other pair." },
  { name: "request_framing", ops: ["=", "!="], example: 'request_framing = "grpc"', values: { "=": FRAMING_VALUES, "!=": FRAMING_VALUES }, help: 'The request\'s message framing: "grpc", "grpc-web", "connect", "sse" or "ndjson". = "*" for any streamed request; != also matches a request that isn\'t streamed.' },
  { name: "response_framing", ops: ["=", "!="], example: 'response_framing = "sse"', values: { "=": FRAMING_VALUES, "!=": FRAMING_VALUES }, help: 'The response\'s message framing, as for request_framing. = "*" for any streamed response; != also matches a response that isn\'t streamed.' },
  { name: "request_head", ops: [":"], example: 'request_head:"authorization"', help: "Contains, ignoring case. Request line plus headers." },
  { name: "request_body", ops: [":"], example: 'request_body:"password"', help: "Contains, ignoring case. Binary bodies never match." },
  { name: "response_head", ops: [":"], example: 'response_head:"set-cookie"', help: "Contains, ignoring case. Status line plus headers." },
  { name: "response_body", ops: [":"], example: 'response_body:"eyJhbGci"', help: "Contains, ignoring case. Binary bodies never match." },
  { name: "note", ops: [":"], example: 'note:"idor"', values: { ":": ['"idor"', "*"] }, help: "Contains, ignoring case. note:* for any pair with a note." },
  { name: "metadata", ops: [":"], example: 'metadata:"workshop"', help: "Contains, ignoring case, anywhere in the metadata." },
];

/**
 * The query function regex(<field>, "<pattern>"), after marasi
 * db/traffic_query_regex.go. `fields` are the fields it takes, in
 * QUERY_FIELDS' order: the structured text fields and status_code (its
 * decimal digits), metadata.<key> (a key is required), a linked finding's
 * or test case's text, and the indexed text fields and messages, whose
 * pattern needs a literal of 3 or more characters. A field's
 * `regexHelp`, when present, describes regex on it in place of its `help`.
 */
export const QUERY_REGEX = {
  name: "regex",
  example: 'regex(path, "^/v\\\\d+/")',
  help:
    "Matches a field against a Go RE2 pattern, anywhere in it unless anchored with ^ and $. " +
    "Case-sensitive unless the pattern starts with (?i). Write each backslash twice: \"\\\\d\", \"\\\\.\". " +
    "On finding and test_case it matches a linked one's text, as finding: searches it. " +
    "On status_code it matches the code's digits, so anchor it: regex(status_code, \"^(401|403|5\\\\d\\\\d)$\"), as \"4\" also matches 204. " +
    "On request_head, request_body, response_head, response_body, note, websocket_message and stream_message the pattern needs a literal of 3 or more characters. " +
    "A pair without a value, such as an in-flight pair's status_code, never matches, so NOT regex(...) includes it.",
  fields: [
    "host", "method", "scheme", "path", "content_type", "status_code", "client_protocol", "origin_protocol", "upstream_proxy",
    "metadata.<key>", "finding", "finding.severity", "test_case", "test_case.category", "test_case.tags",
    "websocket_message", "stream_message", "request_framing", "response_framing",
    "request_head", "request_body", "response_head", "response_body", "note",
  ],
};

/**
 * Returns the query text with `example` appended, separated from any existing
 * text by one space.
 */
export function appendToQuery(text, example) {
  if (!text) return example;
  return /\s$/.test(text) ? text + example : `${text} ${example}`;
}

// Splits query text into words with their offsets: whitespace separates
// words, a quoted string stays inside its word, and each parenthesis is a
// word of its own. `depth` is the number of open parentheses around a word.
function queryWords(text) {
  const words = [];
  let depth = 0;
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (/\s/.test(ch)) {
      i++;
    } else if (ch === "(" || ch === ")") {
      if (ch === ")") depth = Math.max(depth - 1, 0);
      words.push({ text: ch, start: i, end: i + 1, depth });
      if (ch === "(") depth++;
      i++;
    } else {
      const start = i;
      while (i < text.length && !/[\s()]/.test(text[i])) {
        if (text[i] === '"') {
          i++;
          while (i < text.length && text[i] !== '"') i += text[i] === "\\" ? 2 : 1;
        }
        i++;
      }
      i = Math.min(i, text.length);
      words.push({ text: text.slice(start, i), start, end: i, depth });
    }
  }
  return words;
}

// The index of the first word of `term` in `words` where it stands as a
// condition of its own: outside parentheses (a parenthesised `term`, such
// as an OR group, at the top level), not negated and not joined by OR. -1
// when it doesn't.
function findTerm(words, term) {
  const want = queryWords(term);
  for (let i = 0; i + want.length <= words.length; i++) {
    if (!want.every(({ text, depth }, k) => words[i + k].text === text && words[i + k].depth === depth)) continue;
    const before = words[i - 1]?.text;
    const after = words[i + want.length]?.text;
    if (before === "NOT" || before === "OR" || after === "OR") continue;
    return i;
  }
  return -1;
}

/** True when the query has an OR outside parentheses and quotes. */
export function hasTopLevelOr(text) {
  return queryWords(String(text ?? "")).some((word) => word.text === "OR" && word.depth === 0);
}

/**
 * True when the query has `term` as a condition of its own, so the
 * researcher can toggle it off: outside parentheses, not negated and not
 * joined by OR. A parenthesised `term` counts when the query has that group
 * at the top level.
 */
export function hasQueryTerm(text, term) {
  return findTerm(queryWords(text), term) !== -1;
}

/**
 * Returns the query text with `term` removed when it has it as a condition
 * of its own (with the AND that joined it), else with `term` appended. The
 * rest of the text stays as typed.
 */
export function toggleQueryTerm(text, term) {
  const words = queryWords(text);
  const at = findTerm(words, term);
  if (at === -1) return appendToQuery(text.trimEnd(), term);
  let first = at;
  let last = at + queryWords(term).length - 1;
  if (words[first - 1]?.text === "AND") first--;
  else if (words[last + 1]?.text === "AND") last++;
  const next = words[last + 1];
  const from = next ? words[first].start : (words[first - 1]?.end ?? 0);
  const to = next ? next.start : text.length;
  return (text.slice(0, from) + text.slice(to)).trim();
}

const COMPARISONS = new Set(["=", "!=", "<", "<=", ">", ">="]);
const BODY_FIELDS = new Set(["request_body", "response_body"]);
const BOOLEAN_WORDS = new Set(["AND", "OR", "NOT"]);
const BARE_FIELDS = new Set(["in_scope"]);

/**
 * True when the query reads body text: bare text, request_body: or
 * response_body:, or regex on either body. Marasi searches only the first
 * 256 KB of a body's text (marasi docs/adr/2026-12-01-indexed-body-text-is-capped.md),
 * so such a query can miss text further into a cut body.
 */
export function searchesBodyText(text) {
  const words = queryWords(String(text ?? ""));
  for (let i = 0; i < words.length; i++) {
    const word = words[i].text.replace(/^-/, "");
    if (!word || word === "(" || word === ")" || BOOLEAN_WORDS.has(word) || BARE_FIELDS.has(word)) continue;
    if (word === "regex" && words[i + 1]?.text === "(") {
      if (BODY_FIELDS.has((words[i + 2]?.text ?? "").split(",")[0])) return true;
      // Skip the call's arguments, up to its closing parenthesis.
      const depth = words[i + 1].depth;
      i += 2;
      while (i < words.length && !(words[i].text === ")" && words[i].depth === depth)) i++;
      continue;
    }
    if (COMPARISONS.has(word) || COMPARISONS.has(words[i + 1]?.text) || COMPARISONS.has(words[i - 1]?.text)) continue;
    const field = /^([A-Za-z_][\w.]*)(?::|!=|<=|>=|=|<|>)/.exec(word);
    if (field) {
      if (BODY_FIELDS.has(field[1])) return true;
      continue;
    }
    return true;
  }
  return false;
}

// The Ledger field that searches each kind of message, and the field the
// Messages modal's search names for the same text.
const MESSAGE_FIELDS = { websocket: "websocket_message", stream: "stream_message" };

/**
 * The Messages modal's search for the pair a Ledger query found, by the
 * terms that can match one message of `kind` ("websocket" or "stream"):
 * positive bare text, `<kind>_message:"text"` and `regex(<kind>_message, …)`,
 * as bare text and regex(payload, …), joined by OR, since the Ledger's terms
 * may each have matched another message. "" when the query has none.
 */
export function messageSearchFrom(text, kind) {
  const field = MESSAGE_FIELDS[kind];
  if (!field) return "";
  const words = queryWords(String(text ?? ""));
  const terms = [];
  for (let i = 0; i < words.length; i++) {
    const word = words[i].text;
    if (word === "(" || word === ")" || BOOLEAN_WORDS.has(word)) continue;
    const negated = word.startsWith("-") || words[i - 1]?.text === "NOT";
    if (word === "regex" && words[i + 1]?.text === "(") {
      const depth = words[i + 1].depth;
      const end = words.findIndex((w, k) => k > i + 1 && w.text === ")" && w.depth === depth);
      const args = words.slice(i + 2, end === -1 ? words.length : end).map((w) => w.text).join(" ");
      const call = /^([\w.]+)\s*,\s*("(?:[^"\\]|\\.)*")$/.exec(args);
      if (!negated && call?.[1] === field) terms.push(`regex(payload, ${call[2]})`);
      i = end === -1 ? words.length : end;
      continue;
    }
    if (negated) continue;
    if (BARE_FIELDS.has(word)) continue;
    if (COMPARISONS.has(word) || COMPARISONS.has(words[i + 1]?.text) || COMPARISONS.has(words[i - 1]?.text)) continue;
    const named = /^([A-Za-z_][\w.]*)(?::|!=|<=|>=|=|<|>)(.*)$/.exec(word);
    if (named) {
      if (named[1] === field && named[2] && named[2] !== "*") terms.push(named[2]);
      continue;
    }
    terms.push(word.startsWith('"') ? word : JSON.stringify(word));
  }
  return [...new Set(terms)].join(" OR ");
}

// Each matched_in source's name, in the order a row's tooltip lists them.
const MATCH_SOURCES = [
  ["request_head", "request head"],
  ["request_body", "request body"],
  ["response_head", "response head"],
  ["response_body", "response body"],
  ["note", "note"],
  ["metadata", "metadata"],
  ["finding", "linked finding"],
  ["test_case", "linked test case"],
  ["websocket_message", "WebSocket messages"],
  ["stream_message", "stream messages"],
];

/**
 * The tooltip for a pair's matched_in (the sources a query's text terms
 * matched, marasi 5da6c4f), or "" when it has none.
 */
export function matchedInLabel(sources) {
  const have = new Set(sources ?? []);
  const names = MATCH_SOURCES.filter(([key]) => have.has(key)).map(([, name]) => name);
  return names.length ? `Matched in ${names.join(", ")}` : "";
}

// A query value as its text: a quoted one unquoted, as Marasi reads it.
const unquote = (value) => {
  if (!value.startsWith('"')) return value;
  try {
    return JSON.parse(value.endsWith('"') && value.length > 1 ? value : `${value}"`);
  } catch {
    return value.replace(/^"|"$/g, "");
  }
};

// A regex() pattern as a JavaScript RegExp's source and flags, or null when
// JavaScript can't read it. RE2's leading (?i) becomes the i flag.
const regexTerm = (quoted) => {
  let source = unquote(quoted);
  let flags = "";
  if (source.startsWith("(?i)")) {
    source = source.slice(4);
    flags = "i";
  }
  try {
    new RegExp(source, flags);
  } catch {
    return null;
  }
  return source ? { regex: source, flags } : null;
};

/**
 * The text terms of a query that can match text Marasi searches as one of
 * `fields` (matched_in sources such as "request_head" or "finding"), as
 * the drawer marks them: positive bare text of 3 or more characters,
 * `<field>:"text"` and `regex(<field>, "…")`. Each is { text } (contains,
 * ignoring case) or { regex, flags }. Negated terms, comparisons and
 * presence (`:*`) are left out; a pattern JavaScript can't read is too.
 */
export function matchTerms(text, fields) {
  const wanted = new Set(fields);
  const words = queryWords(String(text ?? ""));
  const terms = new Map();
  const add = (term) => {
    if (term) terms.set(term.text != null ? `t:${term.text.toLowerCase()}` : `r:${term.flags}:${term.regex}`, term);
  };
  for (let i = 0; i < words.length; i++) {
    const word = words[i].text;
    if (word === "(" || word === ")" || BOOLEAN_WORDS.has(word)) continue;
    const negated = word.startsWith("-") || words[i - 1]?.text === "NOT";
    if (word === "regex" && words[i + 1]?.text === "(") {
      const depth = words[i + 1].depth;
      const end = words.findIndex((w, k) => k > i + 1 && w.text === ")" && w.depth === depth);
      const args = words.slice(i + 2, end === -1 ? words.length : end).map((w) => w.text).join(" ");
      const call = /^([\w.]+)\s*,\s*("(?:[^"\\]|\\.)*")$/.exec(args);
      if (!negated && wanted.has(call?.[1])) add(regexTerm(call[2]));
      i = end === -1 ? words.length : end;
      continue;
    }
    if (negated) continue;
    if (BARE_FIELDS.has(word)) continue;
    if (COMPARISONS.has(word) || COMPARISONS.has(words[i + 1]?.text) || COMPARISONS.has(words[i - 1]?.text)) continue;
    const named = /^([A-Za-z_][\w.]*)(:|!=|<=|>=|=|<|>)(.*)$/.exec(word);
    if (named) {
      const value = unquote(named[3]);
      if (named[2] === ":" && wanted.has(named[1]) && value && named[3] !== "*") add({ text: value });
      continue;
    }
    const value = unquote(word);
    if (value.length >= 3) add({ text: value });
  }
  return [...terms.values()];
}

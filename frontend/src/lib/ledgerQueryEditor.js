// Suggestions for the Ledger's query box, by what the cursor follows:
// nothing (ready-made queries), a field name (its operators), a field and an
// operator (the field's example value), regex( (the fields it takes), or
// part of a word (fields, regex( and AND, OR, NOT that start with it).
// Marasi's parser stays the authority on whether a query is valid; this only
// reads enough to suggest.
//
// Plain module: no CodeMirror or Svelte dependencies. LedgerQueryBox turns
// the result into CodeMirror completions.
import { QUERY_FIELDS, QUERY_REGEX } from "./ledgerQueryFields.js";

const KEYWORDS = ["AND", "OR", "NOT"];
const OPERATOR = /(!=|>=|<=|=|>|<|:)/;

/** The QUERY_FIELDS entry for a field name, including metadata.<key>. */
export function fieldNamed(name) {
  return (
    QUERY_FIELDS.find((f) => f.name === name) ||
    (/^metadata\.\w[\w.]*$/.test(name) ? QUERY_FIELDS.find((f) => f.name === "metadata.<key>") : undefined)
  );
}

// What choosing a field inserts: a field whose only operator is ":" gets it
// straight away; metadata.<key> stops at the dot for the key.
function fieldInsert(field) {
  if (field.name === "metadata.<key>") return "metadata.";
  return field.ops.length === 1 && field.ops[0] === ":" ? `${field.name}:` : `${field.name} `;
}

// regex(<field>, "<pattern>") as typed so far. REGEX_PATTERN: inside the
// open pattern, which is free text. REGEX_FIELD: in the field, with what is
// typed of it. REGEX_AFTER_FIELD: past the field, before the pattern.
const REGEX_PATTERN = /\bregex\(\s*[\w.]*\s*,\s*"(?:[^"\\]|\\.)*$/;
const REGEX_FIELD = /\bregex\(\s*([\w.]*)$/;
const REGEX_AFTER_FIELD = /\bregex\(\s*[\w.]+(?:\s*,|\s)\s*$/;

// The fields regex( takes, as options: a field inserts itself, a comma and
// an empty pattern with the cursor inside it; metadata.<key> stops at the
// dot for the key.
function regexFieldOptions(typed) {
  return QUERY_REGEX.fields
    .map((name) => QUERY_FIELDS.find((f) => f.name === name))
    .map((f) => {
      const common = { detail: `regex(${f.name}, …)`, info: f.regexHelp ?? f.help, kind: "field" };
      if (f.name === "metadata.<key>") return { ...common, label: "metadata.", insert: "metadata.", next: true };
      const insert = `${f.name}, "")`;
      return { ...common, label: f.name, insert, caret: insert.length - 2, next: false };
    })
    .filter((o) => o.label.startsWith(typed) && o.label !== typed);
}

// The values suggested after `op`: the field's own list for it, else the
// example's value when the example uses `op` (`status_code >= 500` → `500`).
function valuesAfter(field, op) {
  if (field.values?.[op]) return field.values[op];
  const m = field.example.match(/^[\w.<>]+\s*(!=|>=|<=|=|>|<|:)\s*(.*)$/);
  return m && m[1] === op ? [m[2]] : [];
}

/**
 * Where to underline Marasi's query error in `doc`: { from, to } as editor
 * (UTF-16) offsets, or null for no underline. It covers the word starting at
 * the error's 1-based position, which Marasi counts in characters (a quoted
 * string whole, as a regex pattern may hold spaces and parentheses; a comma
 * ends a word), or the rest of the query when no word starts there. An error without a position,
 * such as one in the exclusion, or one past the end underlines nothing.
 */
export function queryErrorRange(doc, error) {
  if (!error?.position) return null;
  const from = Array.from(doc).slice(0, Math.max(error.position - 1, 0)).join("").length;
  const word = doc.slice(from).match(/^"(?:[^"\\]|\\.)*"?|^[^\s(),]+/)?.[0];
  const to = word ? from + word.length : doc.length;
  return to > from ? { from, to } : null;
}

/**
 * Suggestions for the query text before the cursor, or null for none. A
 * suggestion is offered only when it adds to what is typed, so Enter runs a
 * finished query rather than re-inserting what is already there.
 *
 * Returns { from, to?, options }, where `from`/`to` are offsets into the
 * query that the chosen option replaces, and each option is
 * { label, insert, caret?, detail?, info?, kind, section?, next } with
 * `caret` the cursor's offset into `insert` when not at its end, and `next`
 * true when the next suggestions should open after inserting. `explicit` is
 * true
 * when the researcher asked for suggestions (Ctrl-Space); `length` is the
 * whole query's length. `readyMade` lists the { label, query } entries
 * offered in an empty box.
 */
/**
 * Whether the suggestion list opens with its first option chosen, so Enter
 * takes it. In a blank box it opens with none chosen: the box was just
 * cleared or focused, and Enter runs it as it stands (back to live) rather
 * than a ready-made query. Down chooses one.
 */
export function choosesFirstSuggestion(query) {
  return query.trim() !== "";
}

/**
 * Where a suggestion's note goes (CodeMirror's `positionInfo`), from the
 * list's, the chosen option's and the note's rects and the space tooltips
 * may use. With room for `width` px beside the list, it sits there, its top
 * level with the chosen option, as CodeMirror places it. Without (a phone),
 * it hangs under the whole list at a fixed place, rather than CodeMirror's
 * narrow fallback, which covers the options below the chosen one and moves
 * with every step through the list.
 */
export function placeQueryInfo(list, option, info, space, width) {
  const right = space.right - list.right;
  const left = list.left - space.left;
  if (right >= width || left >= width) {
    const side = right >= width ? "right" : "left";
    const height = info.bottom - info.top;
    const top = Math.max(space.top, Math.min(option.top, space.bottom - height)) - list.top;
    return { style: `top: ${top}px; max-width: ${width}px`, class: `cm-completionInfo-${side}` };
  }
  return { style: "top: 100%; left: 0; right: 0; width: auto; max-width: none", class: "cm-completionInfo-below" };
}

// CodeMirror keeps a completion explicit for as long as its list stays open,
// so typing or pasting after the ready-made list (opened on focus) or
// Ctrl-Space would keep offering every field. Count a request as explicit
// only at the position where it was made.
export function explicitCompletion() {
  let requestedAt = -1;
  return {
    request(pos) {
      requestedAt = pos;
    },
    at(explicit, pos) {
      return explicit && pos === requestedAt;
    },
  };
}

/** True when the cursor at the end of `before` sits inside an unclosed `"..."` literal. */
function insideOpenQuote(before) {
  let open = false;
  for (let i = 0; i < before.length; i++) {
    const ch = before[i];
    if (open && ch === "\\") {
      i++;
      continue;
    }
    if (ch === '"') open = !open;
  }
  return open;
}

export function querySuggestions(before, length, explicit = false, readyMade = []) {
  const pos = before.length;
  if (!before.trim() && readyMade.length) {
    if (length && !explicit) return null;
    return {
      from: 0,
      to: length,
      options: readyMade.map((q) => ({
        label: q.label, insert: q.query, detail: q.query, kind: "query", section: "Ready-made queries", next: false,
      })),
    };
  }

  // A regex pattern is free text: no fields or keywords inside it.
  if (REGEX_PATTERN.test(before) || REGEX_AFTER_FIELD.test(before)) return null;
  let m = before.match(REGEX_FIELD);
  if (m) {
    const options = regexFieldOptions(m[1]);
    return options.length ? { from: pos - m[1].length, options } : null;
  }

  const inQuote = insideOpenQuote(before);

  if (!inQuote) {
    m = before.match(/(\w[\w.]*)\s+$/);
    const afterField = m && !KEYWORDS.includes(m[1]) ? fieldNamed(m[1]) : undefined;
    if (afterField) {
      return {
        from: pos,
        options: afterField.ops.map((op) => ({
          label: op, insert: op === ":" ? ":" : `${op} `, detail: `${m[1]} ${op} …`, info: afterField.help, kind: "operator", next: true,
        })),
      };
    }
  }

  m = before.match(new RegExp(`(\\w[\\w.]*)\\s*${OPERATOR.source}\\s*("?[^"\\s]*)$`));
  const valueField = m ? fieldNamed(m[1]) : undefined;
  if (valueField) {
    // Only values that extend what is typed, so Enter on a value the
    // researcher finished runs the query instead of replacing it.
    const typedValue = m[3];
    const values = valuesAfter(valueField, m[2]).filter((v) => v !== typedValue && v.startsWith(typedValue));
    if (!values.length) return null;
    return {
      from: pos - typedValue.length,
      options: values.map((value) => ({
        label: value, insert: `${value} `, detail: "example", info: valueField.help, kind: "value", next: false,
      })),
    };
  }

  // Inside an unclosed quoted string (e.g. `note:"log in` or `"hello ho`),
  // never offer field names, operators or keywords.
  if (inQuote) return null;

  const word = before.match(/[\w.]+$/)?.[0] ?? "";
  if (!word && !explicit) return null;
  // Prefix-only: "sta" offers status_code, not every field containing s…t…a.
  const typed = word.toLowerCase();
  const options = [
    ...QUERY_FIELDS.map((f) => ({
      label: f.name === "metadata.<key>" ? "metadata." : f.name,
      insert: fieldInsert(f), detail: f.ops.join(" "), info: `${f.help}\nExample: ${f.example}`, kind: "field", next: true,
    })),
    {
      label: `${QUERY_REGEX.name}(`, insert: `${QUERY_REGEX.name}(`, detail: "field, pattern",
      info: `${QUERY_REGEX.help}\nExample: ${QUERY_REGEX.example}`, kind: "function", next: true,
    },
    ...KEYWORDS.map((k) => ({ label: k, insert: `${k} `, detail: "operator", kind: "keyword", next: false })),
  ].filter((o) => o.label.toLowerCase().startsWith(typed) && o.label.toLowerCase() !== typed);
  return options.length ? { from: pos - word.length, options } : null;
}

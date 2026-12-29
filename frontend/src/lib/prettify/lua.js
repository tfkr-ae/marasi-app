// Whitespace-only Lua formatter: fixes block indentation for functions,
// conditionals, loops, repeat/until, standalone do blocks, tables, and
// multi-line groupings while preserving every token, string (single, double,
// and long bracket `[[...]]` / `[=[...]=]`), and comment (`--` and `--[[...]]`)
// verbatim. Invalid or truncated Lua is laid out as far as it can be read.
import { isSpace } from "./lines.js";

const INDENT = "  ";
const MAX_INDENT = 100;
const INDENTS = Array.from({ length: MAX_INDENT + 1 }, (_, depth) => INDENT.repeat(depth));

const isWordStart = (c) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95;
const isWordPart = (c) => isWordStart(c) || (c >= 48 && c <= 57);
const isHorizSpace = (c) => c === 32 || c === 9 || c === 11 || c === 12;

const BLOCK_KINDS = new Set(["function", "if", "loop", "do"]);

// Matches `[` + `=`*k + `[` at `i`. Returns `{ eq, end }` or null.
function matchLongOpen(text, i) {
  if (text.charCodeAt(i) !== 91) return null; // '['
  let j = i + 1;
  while (j < text.length && text.charCodeAt(j) === 61) j++; // '='
  if (text.charCodeAt(j) !== 91) return null; // '['
  return { eq: j - i - 1, end: j + 1 };
}

// Matches `]` + `=`*eq + `]` at `i`. Returns index past closing `]`, or -1.
function matchLongClose(text, i, eq) {
  if (text.charCodeAt(i) !== 93) return -1; // ']'
  const end = i + 1 + eq;
  if (end >= text.length || text.charCodeAt(end) !== 93) return -1;
  for (let k = i + 1; k < end; k++) {
    if (text.charCodeAt(k) !== 61) return -1;
  }
  return end + 1;
}

// Splits `text` into line records while lexing strings, comments, words, and
// delimiters so multi-line strings and block comments stay untouched verbatim.
function lexLines(text) {
  const lines = [];
  const n = text.length;
  let i = 0;

  // Multi-line lexical state carried across line breaks:
  // null | { kind: "long", eq } | { kind: "quote", ch }
  let state = null;
  let afterAccess = false; // Whether previous code token was "." or ":".

  let lineStart = 0;
  let startsVerbatim = false;
  let firstContent = -1;
  let lastContent = -1;
  let tokens = [];

  const markContent = (start, end) => {
    if (firstContent < 0) firstContent = start;
    lastContent = end;
  };

  const finishLine = (lineEnd) => {
    lines.push({
      start: lineStart,
      end: lineEnd,
      startsVerbatim,
      endsVerbatim: state !== null,
      firstContent,
      lastContent,
      tokens,
    });
    startsVerbatim = state !== null;
    firstContent = -1;
    lastContent = -1;
    tokens = [];
  };

  while (i < n) {
    const c = text.charCodeAt(i);

    // Line breaks: CRLF, LF, or CR.
    if (c === 10 || c === 13) {
      if (state?.kind === "quote" && !state.continued) state = null;
      finishLine(i);
      if (state?.kind === "quote") state.continued = false;
      if (c === 13 && text.charCodeAt(i + 1) === 10) i += 2;
      else i += 1;
      lineStart = i;
      continue;
    }

    // Continuing a long bracket string or block comment across lines.
    if (state?.kind === "long") {
      if (c === 93) {
        const closed = matchLongClose(text, i, state.eq);
        if (closed >= 0) {
          markContent(i, closed);
          state = null;
          i = closed;
          continue;
        }
      }
      i++;
      continue;
    }

    // Continuing a quoted string after a backslash-escaped line break.
    if (state?.kind === "quote") {
      if (c === 92) {
        // Backslash escape inside string.
        if (i + 1 < n && (text.charCodeAt(i + 1) === 10 || text.charCodeAt(i + 1) === 13)) {
          state.continued = true;
          i++; // Next loop iteration handles the line break while keeping `state`.
        } else {
          i = Math.min(i + 2, n);
        }
        continue;
      }
      if (c === state.ch) {
        markContent(i, i + 1);
        state = null;
      }
      i++;
      continue;
    }

    // Horizontal whitespace outside strings and comments.
    if (isHorizSpace(c)) {
      i++;
      continue;
    }

    // Comments: `--[[...]]` / `--[=[...]=]` or `--...`
    if (c === 45 && text.charCodeAt(i + 1) === 45) {
      const long = matchLongOpen(text, i + 2);
      if (long) {
        markContent(i, long.end);
        i = long.end;
        state = { kind: "long", eq: long.eq };
        // Scan inline remainder of block comment if it closes on the same line.
        while (i < n) {
          const ch = text.charCodeAt(i);
          if (ch === 10 || ch === 13) break;
          if (ch === 93) {
            const closed = matchLongClose(text, i, state.eq);
            if (closed >= 0) {
              markContent(i, closed);
              state = null;
              i = closed;
              break;
            }
          }
          i++;
        }
        continue;
      }
      // Single-line comment: keep up to the line break, trimming only trailing spaces.
      const start = i;
      while (i < n && text.charCodeAt(i) !== 10 && text.charCodeAt(i) !== 13) i++;
      let end = i;
      while (end > start && isHorizSpace(text.charCodeAt(end - 1))) end--;
      markContent(start, end);
      continue;
    }

    // Shebang on the very first line (`#!...`).
    if (i === 0 && c === 35 && text.charCodeAt(1) === 33) {
      const start = i;
      while (i < n && text.charCodeAt(i) !== 10 && text.charCodeAt(i) !== 13) i++;
      let end = i;
      while (end > start && isHorizSpace(text.charCodeAt(end - 1))) end--;
      markContent(start, end);
      continue;
    }

    // Single- or double-quoted strings.
    if (c === 34 || c === 39) {
      const quote = c;
      const start = i;
      i++;
      let closed = false;
      while (i < n) {
        const ch = text.charCodeAt(i);
        if (ch === 92) {
          if (i + 1 < n && (text.charCodeAt(i + 1) === 10 || text.charCodeAt(i + 1) === 13)) {
            state = { kind: "quote", ch: quote, continued: true };
            i++;
            break;
          }
          i = Math.min(i + 2, n);
          continue;
        }
        if (ch === quote) {
          i++;
          closed = true;
          break;
        }
        if (ch === 10 || ch === 13) break; // Unclosed string ends at line break.
        i++;
      }
      markContent(start, closed ? i : i);
      tokens.push({ kind: "other", text: "" });
      afterAccess = false;
      continue;
    }

    // Long bracket string `[[...]]` / `[=[...]=]`.
    if (c === 91) {
      const long = matchLongOpen(text, i);
      if (long) {
        const start = i;
        markContent(start, long.end);
        i = long.end;
        state = { kind: "long", eq: long.eq };
        while (i < n) {
          const ch = text.charCodeAt(i);
          if (ch === 10 || ch === 13) break;
          if (ch === 93) {
            const closed = matchLongClose(text, i, state.eq);
            if (closed >= 0) {
              markContent(start, closed);
              state = null;
              i = closed;
              break;
            }
          }
          i++;
        }
        tokens.push({ kind: "other", text: "" });
        afterAccess = false;
        continue;
      }
    }

    // Numeric literals (`1.`, `3.14`, `0x1.fp+2`) so a trailing `.` never
    // reads as field access (while `1..2` leaves `..` as concatenation).
    if (c >= 48 && c <= 57) {
      const start = i;
      const isHex = c === 48 && (text.charCodeAt(i + 1) === 120 || text.charCodeAt(i + 1) === 88);
      if (isHex) i += 2;
      while (i < n) {
        const ch = text.charCodeAt(i);
        if ((ch >= 48 && ch <= 57) || (isHex && ((ch >= 65 && ch <= 70) || (ch >= 97 && ch <= 102)))) {
          i++;
          continue;
        }
        if (ch === 46 && text.charCodeAt(i + 1) !== 46) {
          i++;
          continue;
        }
        if ((!isHex && (ch === 101 || ch === 69)) || (isHex && (ch === 112 || ch === 80))) {
          i++;
          if (i < n && (text.charCodeAt(i) === 43 || text.charCodeAt(i) === 45)) i++;
          continue;
        }
        break;
      }
      markContent(start, i);
      tokens.push({ kind: "other", text: "" });
      afterAccess = false;
      continue;
    }

    // Identifiers and keywords.
    if (isWordStart(c)) {
      const start = i;
      i++;
      while (i < n && isWordPart(text.charCodeAt(i))) i++;
      const word = text.slice(start, i);
      markContent(start, i);
      tokens.push({ kind: afterAccess ? "other" : "word", text: word });
      afterAccess = false;
      continue;
    }

    // Punctuation and operators.
    if (c === 123 || c === 125 || c === 40 || c === 41 || c === 91 || c === 93) {
      const ch = text[i];
      markContent(i, i + 1);
      tokens.push({ kind: "punct", text: ch });
      afterAccess = false;
      i++;
      continue;
    }

    // `.` or `:` (distinguishing `..` / `...` / `::` which are not field access).
    if (c === 46) {
      const start = i;
      while (i < n && text.charCodeAt(i) === 46) i++;
      markContent(start, i);
      tokens.push({ kind: "other", text: text.slice(start, i) });
      afterAccess = i - start === 1;
      continue;
    }
    if (c === 58) {
      const start = i;
      if (text.charCodeAt(i + 1) === 58) i += 2;
      else i += 1;
      markContent(start, i);
      tokens.push({ kind: "other", text: text.slice(start, i) });
      afterAccess = i - start === 1;
      continue;
    }

    // Any other non-whitespace character (numbers, operators, etc.).
    const start = i;
    i++;
    while (i < n) {
      const ch = text.charCodeAt(i);
      if (
        isSpace(ch) ||
        isWordStart(ch) ||
        ch === 34 ||
        ch === 39 ||
        ch === 45 ||
        ch === 46 ||
        ch === 58 ||
        ch === 123 ||
        ch === 125 ||
        ch === 40 ||
        ch === 41 ||
        ch === 91 ||
        ch === 93
      ) {
        break;
      }
      i++;
    }
    markContent(start, i);
    tokens.push({ kind: "other", text: "" });
    afterAccess = false;
  }

  finishLine(n);
  return lines;
}

// Pops the topmost frame matching `predicate`, returning it or null.
function popMatching(stack, predicate) {
  for (let idx = stack.length - 1; idx >= 0; idx--) {
    if (predicate(stack[idx])) {
      const frame = stack[idx];
      stack.length = idx;
      return frame;
    }
  }
  return null;
}

// Finds the topmost frame matching `predicate` without popping it.
function findMatching(stack, predicate) {
  for (let idx = stack.length - 1; idx >= 0; idx--) {
    if (predicate(stack[idx])) return stack[idx];
  }
  return null;
}

function tryClose(stack, token) {
  if (token.kind === "punct") {
    if (token.text === "}") return popMatching(stack, (f) => f.kind === "{");
    if (token.text === ")") return popMatching(stack, (f) => f.kind === "(");
    if (token.text === "]") return popMatching(stack, (f) => f.kind === "[");
    return null;
  }
  if (token.kind === "word") {
    if (token.text === "end") return popMatching(stack, (f) => BLOCK_KINDS.has(f.kind));
    if (token.text === "until") return popMatching(stack, (f) => f.kind === "repeat");
  }
  return null;
}

function isLeadingCloserToken(token) {
  if (token.kind === "punct") return token.text === "}" || token.text === ")" || token.text === "]";
  if (token.kind === "word") {
    return (
      token.text === "end" ||
      token.text === "until" ||
      token.text === "elseif" ||
      token.text === "else" ||
      token.text === "then" ||
      token.text === "do"
    );
  }
  return false;
}

/**
 * Formats Lua source code by fixing block indentation while preserving all
 * tokens, strings, and comments verbatim.
 */
export function lua(text) {
  if (!text) return "";
  const lines = lexLines(text);
  const stack = [];
  const out = [];
  let pendingBlank = false;

  const currentDepth = () => (stack.length ? stack[stack.length - 1].bodyDepth : 0);

  for (const line of lines) {
    // Lines continuing a multi-line string or block comment stay verbatim.
    if (line.startsVerbatim) {
      if (pendingBlank && out.length) {
        out.push("");
        pendingBlank = false;
      }
      const sliceEnd = line.endsVerbatim ? line.end : line.lastContent >= 0 ? line.lastContent : line.end;
      out.push(text.slice(line.start, sliceEnd));
      // Process any code tokens that appear after the closing `]=]` on this line.
      const baseDepth = currentDepth();
      const bodyDepth = Math.min(baseDepth + 1, MAX_INDENT);
      for (const token of line.tokens) applyToken(stack, token, baseDepth, bodyDepth);
      continue;
    }

    // Blank line outside verbatim literals: remember up to one blank line.
    if (line.firstContent < 0) {
      if (out.length) pendingBlank = true;
      continue;
    }

    if (pendingBlank) {
      out.push("");
      pendingBlank = false;
    }

    // Consume leading closers / mid-block clauses to determine this line's depth.
    let idx = 0;
    let lineDepth = currentDepth();
    let matchedLeading = false;

    while (idx < line.tokens.length && isLeadingCloserToken(line.tokens[idx])) {
      const token = line.tokens[idx];
      if (token.kind === "word" && (token.text === "elseif" || token.text === "else")) {
        const frame = findMatching(stack, (f) => f.kind === "if");
        if (frame) {
          lineDepth = frame.baseDepth;
          frame.state = token.text === "elseif" ? "cond" : "else";
          matchedLeading = true;
          idx++;
        }
        break;
      }
      if (token.kind === "word" && token.text === "then") {
        const frame = findMatching(stack, (f) => f.kind === "if" && f.state === "cond");
        if (frame) {
          lineDepth = frame.baseDepth;
          frame.state = "body";
          matchedLeading = true;
          idx++;
        }
        break;
      }
      if (token.kind === "word" && token.text === "do") {
        const frame = findMatching(stack, (f) => f.kind === "loop" && f.state === "cond");
        if (frame) {
          lineDepth = frame.baseDepth;
          frame.state = "body";
          matchedLeading = true;
          idx++;
        }
        break;
      }
      const popped = tryClose(stack, token);
      if (!popped) {
        if (!matchedLeading) lineDepth = currentDepth();
        idx++;
        continue;
      }
      lineDepth = popped.baseDepth;
      matchedLeading = true;
      idx++;
      // `until <cond>` stops the leading-closer scan so `<cond>` isn't treated as leading.
      if (token.kind === "word" && token.text === "until") break;
    }

    const contentEnd = line.endsVerbatim ? line.end : line.lastContent;
    const indent = INDENTS[lineDepth < MAX_INDENT ? lineDepth : MAX_INDENT];
    out.push(indent + text.slice(line.firstContent, contentEnd));

    // Process remaining tokens on the line; any openers pushed on this line share
    // `lineDepth` as their base so `foo({` indents once, not twice.
    const nextDepth = Math.min(lineDepth + 1, MAX_INDENT);
    for (; idx < line.tokens.length; idx++) {
      applyToken(stack, line.tokens[idx], lineDepth, nextDepth);
    }
  }

  return out.join("\n");
}

function applyToken(stack, token, baseDepth, bodyDepth) {
  if (token.kind === "punct") {
    if (token.text === "{" || token.text === "(" || token.text === "[") {
      stack.push({ kind: token.text, state: "body", baseDepth, bodyDepth });
      return;
    }
    tryClose(stack, token);
    return;
  }
  if (token.kind !== "word") return;
  switch (token.text) {
    case "function":
      stack.push({ kind: "function", state: "body", baseDepth, bodyDepth });
      return;
    case "if":
      stack.push({ kind: "if", state: "cond", baseDepth, bodyDepth });
      return;
    case "then": {
      const top = stack[stack.length - 1];
      if (top?.kind === "if" && top.state === "cond") top.state = "body";
      return;
    }
    case "elseif": {
      const top = stack[stack.length - 1];
      if (top?.kind === "if") top.state = "cond";
      return;
    }
    case "else": {
      const top = stack[stack.length - 1];
      if (top?.kind === "if") top.state = "else";
      return;
    }
    case "for":
    case "while":
      stack.push({ kind: "loop", state: "cond", baseDepth, bodyDepth });
      return;
    case "do": {
      const top = stack[stack.length - 1];
      if (top?.kind === "loop" && top.state === "cond") top.state = "body";
      else stack.push({ kind: "do", state: "body", baseDepth, bodyDepth });
      return;
    }
    case "repeat":
      stack.push({ kind: "repeat", state: "body", baseDepth, bodyDepth });
      return;
    case "end":
    case "until":
      tryClose(stack, token);
      return;
  }
}

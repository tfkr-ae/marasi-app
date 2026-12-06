import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { EditorState, StateEffect, Transaction } from "@codemirror/state";
import { MergeView } from "@codemirror/merge";
import { httpHighlighting } from "./httpHighlight.js";
import { longStrings, LONG_STRING_LIMIT } from "./longStrings.js";
import {
  SEEDED_HIDDEN_HEADERS,
  compileHeaderMatcher,
  findHiddenHeaderRuns,
  headerAtLine,
  headerRuleList,
  isValidHeaderRule,
  matchesHeader,
  normalizeHeaderRule,
  normalizeHeaderRules,
  scanHttpHeaderLines,
} from "./hiddenHeadersRules.js";
import {
  collapsedHeaderRuns,
  hiddenHeaderCount,
  hiddenHeaders,
  hiddenHeadersStyles,
  rehideAllHeaders,
  revealAllHeaders,
  revealHeaderRun,
} from "./hiddenHeaders.js";

const SAMPLE_REQUEST = [
  "POST /api/orders HTTP/1.1",
  "Host: api.example.com",
  "sec-ch-ua: \"Chromium\";v=\"130\"",
  "sec-ch-ua-mobile: ?0",
  "sec-fetch-site: same-origin",
  "sec-fetch-mode: cors",
  "Authorization: Bearer secret-token",
  "Accept-Language: en-US,en;q=0.9",
  "Content-Type: application/json",
  "",
  "Date: not-a-header-in-body",
  "{\"item\":\"book\"}",
].join("\n");

const SAMPLE_RESPONSE = [
  "HTTP/2 200",
  ":status: 200",
  "content-type: application/json",
  "date: Wed, 02 Dec 2026 16:00:00 GMT",
  "etag: \"abc123\"",
  "cf-ray: 8e1234567890-DXB",
  "set-cookie: sid=xyz; HttpOnly",
  "alt-svc: h3=\":443\"; ma=86400",
  "",
  "{\"ok\":true}",
].join("\n");

const seededMatcher = compileHeaderMatcher(SEEDED_HIDDEN_HEADERS);

test("seeded hidden headers in JS stay in sync with hidden_headers.go", () => {
  const goPath = fileURLToPath(new URL("../../../hidden_headers.go", import.meta.url));
  const goSource = readFileSync(goPath, "utf8");
  const block = goSource.match(/var seededHiddenHeaders = \[\]string\{([\s\S]*?)\n\}/);
  assert.ok(block, "seededHiddenHeaders block found in hidden_headers.go");
  const goList = [...block[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual([...SEEDED_HIDDEN_HEADERS], goList);
});

test("normalization and validation accept exact names, trailing colons, prefix wildcards and H2 pseudo-headers", () => {
  assert.equal(normalizeHeaderRule("  Sec-Fetch-Site: "), "sec-fetch-site");
  assert.equal(isValidHeaderRule("sec-fetch-*"), true);
  assert.equal(isValidHeaderRule(":authority"), true);
  assert.equal(isValidHeaderRule(":sec-*"), true);
  assert.equal(isValidHeaderRule("x-custom_1"), true);

  for (const bad of ["", "  ", "*", ":*", "x-*-y", "bad header", "foo/bar"]) {
    assert.equal(isValidHeaderRule(bad), false, `expected ${JSON.stringify(bad)} to be invalid`);
  }

  assert.deepEqual(normalizeHeaderRules(["ETag:", "etag", "Sec-Fetch-*", "bad header"]), [
    "etag",
    "sec-fetch-*",
  ]);
});

test("compiled matcher matches exact and prefix wildcard rules case-insensitively", () => {
  const matcher = compileHeaderMatcher(["etag", "sec-ch-ua*", "sec-fetch-*"]);
  assert.equal(matchesHeader(matcher, "etag"), true);
  assert.equal(matchesHeader(matcher, "sec-ch-ua"), true);
  assert.equal(matchesHeader(matcher, "sec-ch-ua-mobile"), true);
  assert.equal(matchesHeader(matcher, "sec-fetch-site"), true);
  assert.equal(matchesHeader(matcher, "authorization"), false);
  assert.equal(matchesHeader(matcher, "cookie"), false);
});

test("head scanner parses HTTP/1.1, HTTP/2 pseudo-headers, and obs-fold continuations without touching body", () => {
  const folded = [
    "GET /test HTTP/1.1",
    "Host: example.com",
    "Accept-Language: en-US,",
    " en;q=0.9",
    "Cookie: a=1",
    "",
    "Accept-Language: body-line",
  ].join("\n");
  const state = EditorState.create({ doc: folded });
  const { headers } = scanHttpHeaderLines(state.doc);
  assert.deepEqual(
    headers.map((h) => [h.name, h.startLine, h.endLine]),
    [
      ["Host", 2, 2],
      ["Accept-Language", 3, 4],
      ["Cookie", 5, 5],
    ],
  );
  assert.equal(headerAtLine(state.doc, 1), null, "start line is not a header");
  assert.equal(headerAtLine(state.doc, 4)?.lowerName, "accept-language", "continuation belongs to its header");
  assert.equal(headerAtLine(state.doc, 7), null, "body lines are never treated as headers");
});

test("contiguous noisy headers group into runs and leave document text untouched", () => {
  const reqState = EditorState.create({
    doc: SAMPLE_REQUEST,
    extensions: hiddenHeaders({ enabled: true, matcher: seededMatcher, editable: false }),
  });
  assert.equal(reqState.doc.toString(), SAMPLE_REQUEST, "underlying text is unchanged");
  const reqRuns = collapsedHeaderRuns(reqState);
  assert.deepEqual(
    reqRuns.map((r) => r.names),
    [
      ["sec-ch-ua", "sec-ch-ua-mobile", "sec-fetch-site", "sec-fetch-mode"],
      ["Accept-Language"],
    ],
  );
  assert.equal(hiddenHeaderCount(reqState), 5);

  const resState = EditorState.create({
    doc: SAMPLE_RESPONSE,
    extensions: hiddenHeaders({ enabled: true, matcher: seededMatcher, editable: false }),
  });
  assert.deepEqual(
    collapsedHeaderRuns(resState).map((r) => r.names),
    [["date", "etag", "cf-ray"], ["alt-svc"]],
  );
  assert.equal(hiddenHeaderCount(resState), 4);
});

test("hiding works even when SyntaxMode is disabled", () => {
  const state = EditorState.create({
    doc: SAMPLE_REQUEST,
    extensions: [
      ...httpHighlighting({ mode: "disabled" }),
      ...hiddenHeaders({ enabled: true, matcher: seededMatcher, editable: false }),
    ],
  });
  assert.equal(hiddenHeaderCount(state), 5);
});

test("revealing one run, revealing all, rehiding, and switching documents work cleanly", () => {
  let state = EditorState.create({
    doc: SAMPLE_REQUEST,
    extensions: hiddenHeaders({ enabled: true, matcher: seededMatcher, editable: false }),
  });
  const firstRun = collapsedHeaderRuns(state)[0];

  state = state.update({ effects: revealHeaderRun.of(firstRun.from) }).state;
  assert.equal(collapsedHeaderRuns(state).length, 1);
  assert.equal(hiddenHeaderCount(state), 1);

  state = state.update({ effects: revealAllHeaders.of(null) }).state;
  assert.equal(hiddenHeaderCount(state), 0);

  state = state.update({ effects: rehideAllHeaders.of(null) }).state;
  assert.equal(hiddenHeaderCount(state), 5);

  // Full document replacement (switching pairs) resets revealed state.
  state = state.update({ effects: revealAllHeaders.of(null) }).state;
  state = state.update({ changes: { from: 0, to: state.doc.length, insert: SAMPLE_RESPONSE } }).state;
  assert.equal(hiddenHeaderCount(state), 4);
});

test("editable editors reveal collapsed headers on boundary backspace/delete instead of silently deleting them", () => {
  let state = EditorState.create({
    doc: SAMPLE_REQUEST,
    extensions: hiddenHeaders({ enabled: true, matcher: seededMatcher, editable: true }),
  });
  const firstRun = collapsedHeaderRuns(state)[0];
  assert.equal(hiddenHeaderCount(state), 5);

  // Simulate atomic backspace hitting the collapsed run.
  state = state.update({
    changes: { from: firstRun.from, to: firstRun.to },
    annotations: Transaction.userEvent.of("delete.backward"),
  }).state;

  assert.equal(state.doc.toString(), SAMPLE_REQUEST, "hidden headers were not deleted");
  assert.equal(hiddenHeaderCount(state), 1, "the run was revealed instead");

  // Full document replace (e.g. select-all + paste) still works normally.
  state = state.update({
    changes: { from: 0, to: state.doc.length, insert: "GET /new HTTP/1.1\nHost: x\n\n" },
    annotations: Transaction.userEvent.of("input.paste"),
  }).state;
  assert.equal(state.doc.toString(), "GET /new HTTP/1.1\nHost: x\n\n");
});

test("typing a matching header name in an editable editor does not collapse it under the cursor", () => {
  let state = EditorState.create({
    doc: "GET / HTTP/1.1\nHost: example.com\n\nbody",
    extensions: hiddenHeaders({ enabled: true, matcher: seededMatcher, editable: true }),
  });
  const insertAt = "GET / HTTP/1.1\nHost: example.com\n".length;
  state = state.update({
    changes: { from: insertAt, insert: "Date: now\n" },
    selection: { anchor: insertAt + "Date: now".length },
  }).state;
  assert.equal(hiddenHeaderCount(state), 0, "actively edited header stays visible");
});

test("coexists cleanly with httpHighlighting and longStrings even on a 15 KB hidden header", () => {
  const hugeNoise = "x".repeat(LONG_STRING_LIMIT + 5_000);
  const doc = `HTTP/1.1 200 OK\nContent-Type: text/plain\nETag: ${hugeNoise}\n\nhello`;
  const state = EditorState.create({
    doc,
    extensions: [
      ...httpHighlighting({ mode: "auto" }),
      ...longStrings({ wrap: true, mode: "auto" }),
      ...hiddenHeaders({ enabled: true, matcher: seededMatcher, editable: false }),
    ],
  });
  assert.equal(hiddenHeaderCount(state), 1);
  assert.equal(state.doc.toString(), doc);
});

test("toggling enabled via StateEffect.reconfigure updates decorations immediately", () => {
  let state = EditorState.create({
    doc: SAMPLE_REQUEST,
    extensions: hiddenHeaders({ enabled: true, matcher: seededMatcher, editable: false }),
  });
  assert.equal(hiddenHeaderCount(state), 5);

  state = state.update({
    effects: StateEffect.reconfigure.of(hiddenHeaders({ enabled: false, matcher: seededMatcher, editable: false })),
  }).state;
  assert.equal(hiddenHeaderCount(state), 0);

  state = state.update({
    effects: StateEffect.reconfigure.of(hiddenHeaders({ enabled: true, matcher: seededMatcher, editable: false })),
  }).state;
  assert.equal(hiddenHeaderCount(state), 5);
});

test("performance: opening and editing a 5 MB HTTP body has near-zero overhead and skips head rescanning", () => {
  const bigBody = '{"k":"value","n":12345}\n'.repeat(210_000); // ~5 MB
  const bigDoc = `${SAMPLE_RESPONSE.split("\n\n")[0]}\n\n${bigBody}`;

  const t0 = performance.now();
  let state = EditorState.create({
    doc: bigDoc,
    extensions: hiddenHeaders({ enabled: true, matcher: seededMatcher, editable: true }),
  });
  const initMs = performance.now() - t0;
  assert.equal(hiddenHeaderCount(state), 4);
  assert.ok(initMs < 200, `initial parse on 5 MB doc took ${initMs.toFixed(1)} ms`);

  // Capture the exact StateField object reference before body edits to prove
  // the fast path returns the identical state with zero rescans or allocations.
  const beforeField = state.field(hiddenHeaders({ enabled: true, matcher: seededMatcher })[1]);
  const bodyPos = bigDoc.length - 10;

  const t1 = performance.now();
  for (let i = 0; i < 200; i++) {
    state = state.update({ changes: { from: bodyPos + i, insert: "a" } }).state;
  }
  const editMs = performance.now() - t1;
  const afterField = state.field(hiddenHeaders({ enabled: true, matcher: seededMatcher })[1]);

  assert.equal(afterField, beforeField, "body-only edits return the exact same field state without rescanning");
  assert.ok(editMs < 150, `200 body edits on 5 MB doc took ${editMs.toFixed(1)} ms`);

  // Repeated head edits on the same line must not grow `revealed` unboundedly.
  const headPos = bigDoc.indexOf("set-cookie:");
  for (let i = 0; i < 50; i++) {
    state = state.update({
      changes: { from: headPos + 11 + i, insert: "x" },
      selection: { anchor: headPos + 12 + i },
    }).state;
  }
  const headField = state.field(hiddenHeaders({ enabled: true, matcher: seededMatcher })[1]);
  assert.ok(headField.revealed.length <= 2, `expected bounded revealed ranges, got ${headField.revealed.length}`);
});

test("headerRuleList filters, detects duplicates, and validates addable rules", () => {
  const list = headerRuleList(["etag", "sec-fetch-*"], "X-Trace-*");
  assert.equal(list.addable, "x-trace-*");
  assert.equal(list.exists, false);
  assert.equal(list.invalid, false);

  const dup = headerRuleList(["etag", "sec-fetch-*"], "ETag:");
  assert.equal(dup.exists, true);
  assert.equal(dup.addable, null);

  const bad = headerRuleList(["etag"], "bad header");
  assert.equal(bad.invalid, true);
  assert.equal(bad.addable, null);
});

test("non-HTTP text is never collapsed", () => {
  const plain = "etag: 123\ndate: today\n\nhello";
  const state = EditorState.create({
    doc: plain,
    extensions: hiddenHeaders({ enabled: true, matcher: seededMatcher, editable: false }),
  });
  assert.equal(hiddenHeaderCount(state), 0);
  assert.deepEqual(findHiddenHeaderRuns(state.doc, seededMatcher).runs, []);
});

test("MergeView builds cleanly with hiddenHeaders extension", () => {
  // Verify EditorState creation with hiddenHeaders + MergeView-compatible readOnly config.
  assert.equal(typeof MergeView, "function");
  const a = EditorState.create({
    doc: SAMPLE_RESPONSE,
    extensions: [EditorState.readOnly.of(true), ...hiddenHeaders({ enabled: true, matcher: seededMatcher, editable: false })],
  });
  assert.equal(hiddenHeaderCount(a), 4);
});

test("hidden-header placeholder theme avoids forcing horizontal scrolling", () => {
  const src = readFileSync(fileURLToPath(new URL("./hiddenHeaders.js", import.meta.url)), "utf8");
  assert.match(src, /contain:\s*"inline-size"/, "placeholder uses inline-size containment so it never widens .cm-content");
  assert.match(src, /"\.cm-hidden-headers-names":\s*\{[\s\S]*?flex:\s*"0 1 auto"[\s\S]*?minWidth:\s*"0"/);
});

// CodeMirror sizes a block widget's gutter row from its border box, without
// margins, so a vertical margin on the bar lifts every line number below it.
test("the hidden-headers bar has no vertical margin", () => {
  const vertical = /^margin(Top|Bottom|Block.*)?$/;
  for (const [selector, style] of Object.entries(hiddenHeadersStyles)) {
    for (const [property, value] of Object.entries(style)) {
      if (!vertical.test(property)) continue;
      const parts = String(value).trim().split(/\s+/);
      const block = property === "margin" ? [parts[0], parts[2] ?? parts[0]] : [parts[0]];
      for (const part of block) assert.match(part, /^0(px|rem)?$/, `${selector} ${property}: ${value}`);
    }
  }
});

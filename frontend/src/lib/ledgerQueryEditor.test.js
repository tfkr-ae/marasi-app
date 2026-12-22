import { test } from "node:test";
import assert from "node:assert/strict";
import { choosesFirstSuggestion, explicitCompletion, placeQueryInfo, queryErrorRange, querySuggestions } from "./ledgerQueryEditor.js";

// Ticket 06 supplies the real list; any list works here.
const READY_MADE_QUERIES = [
  { label: "Server errors", query: "status_code >= 500" },
  { label: "In any launchpad", query: "launchpad:*" },
];

const labels = (r) => r?.options.map((o) => o.label);

test("an empty query box offers the ready-made queries, replacing the whole query", () => {
  const r = querySuggestions("", 0, false, READY_MADE_QUERIES);
  assert.deepEqual(labels(r), READY_MADE_QUERIES.map((q) => q.label));
  assert.equal(r.options[0].insert, "status_code >= 500");
  assert.deepEqual([r.from, r.to], [0, 0]);
});

test("ready-made queries open on request only once the box holds text elsewhere", () => {
  assert.equal(querySuggestions("", 12, false, READY_MADE_QUERIES), null);
  assert.equal(querySuggestions("", 12, true, READY_MADE_QUERIES).to, 12);
});

test("field names match by prefix only", () => {
  assert.deepEqual(labels(querySuggestions("sta", 3)), ["status_code"]);
  assert.deepEqual(labels(querySuggestions("request_", 8)), ["request_framing", "request_head", "request_body"]);
  assert.deepEqual(labels(querySuggestions("met", 3)), ["method", "metadata.", "metadata"]);
});

test("keywords are offered alongside fields, ignoring case", () => {
  assert.deepEqual(labels(querySuggestions("status_code >= 500 an", 21)), ["AND"]);
});

test("a field followed by a space offers its operators, then continues", () => {
  const r = querySuggestions("status_code ", 12);
  assert.deepEqual(labels(r), ["=", "!=", "<", "<=", ">", ">=", ":"]);
  assert.equal(r.from, 12);
  assert.ok(r.options.every((o) => o.next));
});

test("a field and an operator offer the field's example value", () => {
  const r = querySuggestions("status_code >= ", 15);
  assert.deepEqual(labels(r), ["500"]);
  assert.deepEqual(labels(querySuggestions('request_body:"pa', 16)), ['"password"']);
  assert.equal(querySuggestions('request_body:"pa', 16).from, 13);
});

test("a field with only the : operator gets it when chosen", () => {
  const r = querySuggestions("request_b", 9);
  assert.equal(r.options[0].insert, "request_body:");
});

test("keywords followed by a space are not mistaken for fields", () => {
  assert.equal(querySuggestions("status_code >= 500 AND ", 23), null);
});

test("an unknown word offers nothing", () => {
  assert.equal(querySuggestions("eyJhbG", 6), null);
});

test("a finished value offers nothing, so Enter runs the query", () => {
  assert.equal(querySuggestions("status_code >= 500", 18), null);
  assert.equal(querySuggestions("status_code >= 404", 18), null);
  assert.equal(querySuggestions("launchpad:*", 11), null);
  assert.deepEqual(labels(querySuggestions("status_code >= 5", 16)), ["500"]);
});

test("a word typed in full is not offered back", () => {
  assert.equal(querySuggestions("status_code >= 500 AND", 22), null);
  assert.equal(querySuggestions("host", 4), null);
});

test("without ready-made queries an empty box offers the fields on request only", () => {
  assert.equal(querySuggestions("", 0, false), null);
  assert.ok(labels(querySuggestions("", 0, true)).includes("highlight"));
});

test("the nightly's fields are suggested by prefix", () => {
  assert.deepEqual(labels(querySuggestions("hi", 2)), ["highlight"]);
  assert.deepEqual(labels(querySuggestions("si", 2)), ["sitemap"]);
  assert.deepEqual(labels(querySuggestions("fi", 2)), ["finding", "finding.severity", "finding.cvss_score"]);
  assert.deepEqual(labels(querySuggestions("te", 2)), ["test_case", "test_case.category", "test_case.tags"]);
  assert.deepEqual(labels(querySuggestions("webs", 4)), ["websocket", "websocket_message"]);
  assert.deepEqual(labels(querySuggestions("le", 2)), ["length"]);
});

test("number is the pair number, compared as a whole number", () => {
  assert.deepEqual(labels(querySuggestions("nu", 2)), ["number"]);
  assert.deepEqual(labels(querySuggestions("number ", 7)), ["=", "!=", "<", "<=", ">", ">="]);
  assert.deepEqual(labels(querySuggestions("number = ", 9)), ["10"]);
});

test("length compares as a whole number", () => {
  assert.deepEqual(labels(querySuggestions("length ", 7)), ["=", "!=", "<", "<=", ">", ">="]);
  assert.deepEqual(labels(querySuggestions("length > ", 9)), ["100000"]);
});

test("highlight takes a colour number, or :* for any highlight", () => {
  assert.deepEqual(labels(querySuggestions("highlight ", 10)), ["=", "!=", ":"]);
  assert.deepEqual(labels(querySuggestions("highlight = ", 12)), ["1"]);
  assert.deepEqual(labels(querySuggestions("highlight:", 10)), ["*"]);
  assert.equal(querySuggestions("highlight:*", 11), null);
});

test("status_code offers :* for pairs with a response, and keeps its numeric comparisons", () => {
  assert.deepEqual(labels(querySuggestions("status_code ", 12)), ["=", "!=", "<", "<=", ">", ">=", ":"]);
  assert.deepEqual(labels(querySuggestions("status_code >= ", 15)), ["500"]);
  assert.deepEqual(labels(querySuggestions("status_code:", 12)), ["*"]);
  assert.deepEqual(labels(querySuggestions("status_code :", 13)), ["*"]);
  assert.deepEqual(labels(querySuggestions("NOT status_code:", 16)), ["*"]);
  assert.deepEqual(labels(querySuggestions("-status_code:", 13)), ["*"]);
  assert.equal(querySuggestions("status_code:*", 13), null);
});

test("link fields offer * after the colon, and no made-up uuid after =", () => {
  for (const field of ["launchpad", "finding", "test_case", "websocket"]) {
    assert.deepEqual(labels(querySuggestions(`${field} `, field.length + 1)), ["=", "!=", ":"]);
    assert.ok(labels(querySuggestions(`${field}:`, field.length + 1)).includes("*"));
    assert.equal(querySuggestions(`${field} = `, field.length + 3), null);
  }
  assert.deepEqual(labels(querySuggestions("launchpad:", 10)), ["*"]);
});

test("finding and test_case search their linked text after the colon", () => {
  assert.deepEqual(labels(querySuggestions("finding:", 8)), ['"IDOR"', "*"]);
  assert.deepEqual(labels(querySuggestions("test_case:", 10)), ['"login"', "*"]);
  assert.deepEqual(labels(querySuggestions("finding.severity = ", 19)), ['"Critical"', '"High"', '"Medium"', '"Low"', '"Informational"']);
  assert.deepEqual(labels(querySuggestions("finding.cvss_score ", 19)), ["=", "!=", "<", "<=", ">", ">="]);
  assert.deepEqual(labels(querySuggestions("test_case.tags:", 15)), ['"owasp"', "*"]);
});

test("message fields take contains text, or :* for any message", () => {
  for (const field of ["websocket_message", "stream_message"]) {
    assert.deepEqual(labels(querySuggestions(`${field} `, field.length + 1)), [":"]);
    assert.ok(labels(querySuggestions(`${field}:`, field.length + 1)).includes("*"));
  }
});

test("streamed takes only :*, which NOT negates", () => {
  assert.deepEqual(labels(querySuggestions("stre", 4)), ["stream_message", "streamed"]);
  assert.deepEqual(labels(querySuggestions("streamed ", 9)), [":"]);
  assert.deepEqual(labels(querySuggestions("streamed:", 9)), ["*"]);
  assert.deepEqual(labels(querySuggestions("NOT streamed:", 13)), ["*"]);
  assert.equal(querySuggestions("streamed:*", 10), null);
});

test("request_framing and response_framing offer each framing, and * for any", () => {
  for (const field of ["request_framing", "response_framing"]) {
    assert.deepEqual(labels(querySuggestions(`${field} `, field.length + 1)), ["=", "!="]);
    const values = labels(querySuggestions(`${field} = `, field.length + 3));
    assert.deepEqual(values, ['"grpc"', '"grpc-web"', '"connect"', '"sse"', '"ndjson"', '"*"']);
    assert.deepEqual(labels(querySuggestions(`${field} != `, field.length + 4)), values);
  }
  assert.deepEqual(labels(querySuggestions("response_", 9)), ["response_framing", "response_head", "response_body"]);
});

test("sitemap takes a quoted node name", () => {
  assert.deepEqual(labels(querySuggestions("sitemap ", 8)), ["=", "!="]);
  assert.deepEqual(labels(querySuggestions('sitemap = "', 11)), ['"https://api.acme.test/v2"']);
});

test("in_scope is suggested by prefix and offers = and != with true and false", () => {
  assert.deepEqual(labels(querySuggestions("in", 2)), ["in_scope"]);
  assert.deepEqual(labels(querySuggestions("in_scope ", 9)), ["=", "!="]);
  assert.deepEqual(labels(querySuggestions("in_scope = ", 11)), ["true", "false"]);
  assert.deepEqual(labels(querySuggestions("in_scope != ", 12)), ["true", "false"]);
  assert.deepEqual(labels(querySuggestions("in_scope = t", 12)), ["true"]);
  assert.deepEqual(labels(querySuggestions("NOT in_", 7)), ["in_scope"]);
  assert.equal(querySuggestions("in_scope = true", 15), null);
  assert.equal(querySuggestions("in_scope", 8), null);
});

test("note offers text to search for, or * for any note", () => {
  assert.deepEqual(labels(querySuggestions("note:", 5)), ['"idor"', "*"]);
  assert.equal(querySuggestions("note:*", 6), null);
});

test("metadata.<key> offers * after the colon for a key that is present", () => {
  assert.deepEqual(labels(querySuggestions("metadata.extension ", 19)), ["=", "!=", ":"]);
  assert.deepEqual(labels(querySuggestions("metadata.extension:", 19)), ["*"]);
  assert.deepEqual(labels(querySuggestions("metadata.extension = ", 21)), ['"workshop"']);
});

// The underline covers the word starting at Marasi's 1-based position, as
// offsets into the editor's text.
test("the error underline covers the word at Marasi's 1-based position", () => {
  const doc = 'status_code >= 500 AND bogus = "x"';
  assert.deepEqual(queryErrorRange(doc, { position: 24, message: "unknown field" }), { from: 23, to: 28 });
  assert.equal(doc.slice(23, 28), "bogus");
});

test("the underline stops at a parenthesis", () => {
  assert.deepEqual(queryErrorRange("(host = x)", { position: 9, message: "m" }), { from: 8, to: 9 });
});

test("Marasi counts characters, so the underline lands right after an emoji", () => {
  // "😀" is one character to Marasi but two UTF-16 units to the editor.
  const doc = 'note:"😀" AND bogus';
  assert.deepEqual(queryErrorRange(doc, { position: 14, message: "m" }), { from: 14, to: 19 });
  assert.equal(doc.slice(14, 19), "bogus");
});

test("an error past the end of the query underlines nothing", () => {
  assert.equal(queryErrorRange("host =", { position: 7, message: "expected a value" }), null);
});

test("an error with no position underlines nothing", () => {
  assert.equal(queryErrorRange("host = x", { position: 0, message: "bad exclusion" }), null);
  assert.equal(queryErrorRange("host = x", null), null);
});

test("a dotted metadata path is still a metadata field", () => {
  assert.deepEqual(labels(querySuggestions("metadata.auth.user ", 19)), ["=", "!=", ":"]);
});

// CodeMirror keeps a completion "explicit" while its list stays open, so the
// ready-made list opened on focus would make a pasted query offer every field
// after its closing quote, and Enter would append "host".
test("a request for suggestions is explicit only where it was made", () => {
  const explicit = explicitCompletion();
  assert.equal(explicit.at(true, 0), false);
  explicit.request(0);
  assert.equal(explicit.at(true, 0), true);
  const pasted = 'response_body:"quokka-live"';
  assert.equal(explicit.at(true, pasted.length), false);
  assert.equal(querySuggestions(pasted, pasted.length, explicit.at(true, pasted.length)), null);
  assert.equal(explicit.at(false, 0), false);
  explicit.request(pasted.length);
  assert.equal(explicit.at(true, pasted.length), true);
});

test("id offers = and !=, and no value, since only a real pair's UUID fits", () => {
  assert.ok(labels(querySuggestions("i", 1)).includes("id"));
  assert.deepEqual(labels(querySuggestions("id ", 3)), ["=", "!="]);
  assert.equal(querySuggestions("id = ", 5), null);
});

test("the suggestion list opens with nothing chosen in a blank box, so Enter runs it cleared", () => {
  assert.equal(choosesFirstSuggestion(""), false);
  assert.equal(choosesFirstSuggestion("   "), false);
  assert.equal(choosesFirstSuggestion("sta"), true);
});

const rect = (left, top, right, bottom) => ({ left, top, right, bottom });

test("a suggestion's note sits beside the list, level with the chosen option, when it fits", () => {
  const placed = placeQueryInfo(rect(100, 50, 452, 300), rect(100, 90, 452, 110), rect(0, 0, 300, 60), rect(0, 0, 1600, 900), 352);
  assert.equal(placed.class, "cm-completionInfo-right");
  assert.match(placed.style, /^top: 40px;/);
});

test("on a narrow screen the note hangs under the whole list, wherever the chosen option is", () => {
  const list = rect(60, 70, 340, 240);
  const space = rect(0, 0, 400, 800);
  const first = placeQueryInfo(list, rect(60, 70, 340, 90), rect(0, 0, 300, 60), space, 352);
  const later = placeQueryInfo(list, rect(60, 150, 340, 170), rect(0, 0, 300, 60), space, 352);
  assert.equal(first.class, "cm-completionInfo-below");
  assert.match(first.style, /top: 100%/);
  assert.deepEqual(later, first);
});

test("regex( is offered beside the fields, and opens its field list", () => {
  const r = querySuggestions("reg", 3);
  assert.deepEqual(labels(r), ["regex("]);
  assert.equal(r.options[0].insert, "regex(");
  assert.ok(r.options[0].next);
  assert.deepEqual(labels(querySuggestions("re", 2)), [
    "requested_at", "responded_at", "request_framing", "response_framing",
    "request_head", "request_body", "response_head", "response_body", "regex(",
  ]);
});

test("after regex( only the fields regex takes are offered", () => {
  const r = querySuggestions("regex(", 6);
  assert.deepEqual(labels(r), [
    "host", "method", "scheme", "path", "content_type", "status_code", "client_protocol", "origin_protocol", "upstream_proxy",
    "metadata.", "finding", "finding.severity", "test_case", "test_case.category", "test_case.tags",
    "websocket_message", "stream_message", "request_framing", "response_framing",
    "request_head", "request_body", "response_head", "response_body", "note",
  ]);
  assert.equal(r.from, 6);
  assert.deepEqual(labels(querySuggestions("regex(st", 8)), ["status_code", "stream_message"]);
  assert.equal(querySuggestions("regex(le", 8), null);
  assert.deepEqual(labels(querySuggestions("NOT regex(pa", 12)), ["path"]);
  assert.deepEqual(labels(querySuggestions("host = x AND regex( res", 23)), ["response_framing", "response_head", "response_body"]);
  assert.equal(querySuggestions("regex(path", 10), null);
});

test("a regex field inserts an empty pattern with the cursor inside it", () => {
  const path = querySuggestions("regex(pa", 8).options[0];
  assert.equal(path.insert, 'path, "")');
  assert.equal(path.insert.slice(0, path.caret), 'path, "');
  assert.equal(path.next, false);
  const metadata = querySuggestions("regex(me", 8).options.find((o) => o.label === "metadata.");
  assert.equal(metadata.insert, "metadata.");
  assert.equal(metadata.caret, undefined);
  assert.ok(metadata.next);
  assert.equal(querySuggestions("regex(metadata.", 15), null);
  const status = querySuggestions("regex(sta", 9).options[0];
  assert.equal(status.insert, 'status_code, "")');
  assert.match(status.info, /code's digits/);
});

test("nothing is offered past a regex field or inside its pattern", () => {
  assert.equal(querySuggestions("regex(path ", 11), null);
  assert.equal(querySuggestions("regex(path,", 11), null);
  assert.equal(querySuggestions("regex(path, ", 12), null);
  assert.equal(querySuggestions('regex(note, "host', 17), null);
  assert.equal(querySuggestions('regex(note, "status_code ', 25, true), null);
  assert.equal(querySuggestions('regex(response_body, "card=', 27), null);
  assert.equal(querySuggestions('regex(path, "a\\"b AND ', 22), null);
  assert.equal(querySuggestions('regex(metadata.extension, "^\\\\d', 31), null);
});

test("after a closed regex, the query box suggests as usual", () => {
  assert.deepEqual(labels(querySuggestions('regex(path, "^/api") AN', 23)), ["AND"]);
  assert.deepEqual(labels(querySuggestions('regex(path, "(a|b)") AND ho', 27)), ["host"]);
  assert.equal(querySuggestions('regex(path, "^/api")', 20), null);
});

test("the underline covers a whole quoted pattern and stops at a comma", () => {
  const doc = 'regex(path, "(a b") AND x';
  assert.deepEqual(queryErrorRange(doc, { position: 13, message: "missing closing )" }), { from: 12, to: 18 });
  assert.equal(doc.slice(12, 18), '"(a b"');
  assert.deepEqual(queryErrorRange("regex(bogus, \"x\")", { position: 7, message: "unknown field" }), { from: 6, to: 11 });
});

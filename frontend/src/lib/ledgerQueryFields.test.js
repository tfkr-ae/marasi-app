import { test } from "node:test";
import assert from "node:assert/strict";
import { appendToQuery, hasQueryTerm, hasTopLevelOr, matchedInLabel, matchTerms, messageSearchFrom, QUERY_FIELDS, QUERY_REGEX, searchesBodyText, toggleQueryTerm } from "./ledgerQueryFields.js";

test("toggling a term into an empty query makes it the whole query", () => {
  assert.equal(toggleQueryTerm("", "note:*"), "note:*");
});

test("toggling a term the query lacks appends it after one space", () => {
  assert.equal(toggleQueryTerm("status_code >= 500", "note:*"), "status_code >= 500 note:*");
});

test("toggling a term the query has removes it and keeps the rest as typed", () => {
  assert.equal(toggleQueryTerm('host = "a.test"   note:*  method = "GET"', "note:*"), 'host = "a.test"   method = "GET"');
  assert.equal(toggleQueryTerm("note:*", "note:*"), "");
});

test("removing a term also removes the AND that joined it", () => {
  assert.equal(toggleQueryTerm("status_code >= 500 AND note:*", "note:*"), "status_code >= 500");
  assert.equal(toggleQueryTerm("note:* AND status_code >= 500", "note:*"), "status_code >= 500");
});

test("a term spanning several words is found and removed whole", () => {
  assert.ok(hasQueryTerm("finding:* highlight = 3", "highlight = 3"));
  assert.equal(toggleQueryTerm("highlight = 3 finding:*", "highlight = 3"), "finding:*");
});

test("a term inside quotes, joined by OR or negated is not the term itself", () => {
  assert.ok(!hasQueryTerm('note:"note:*"', "note:*"));
  assert.ok(!hasQueryTerm("finding:* OR note:*", "note:*"));
  assert.ok(!hasQueryTerm("note:* OR finding:*", "note:*"));
  assert.ok(!hasQueryTerm("NOT note:*", "note:*"));
  assert.ok(!hasQueryTerm("-note:*", "note:*"));
  assert.ok(!hasQueryTerm("(note:* host = \"a\")", "note:*"));
  assert.equal(toggleQueryTerm("NOT note:*", "note:*"), "NOT note:* note:*");
});

test("an example inserted into an empty query box becomes the whole query", () => {
  assert.equal(appendToQuery("", 'host = "*.acme.test"'), 'host = "*.acme.test"');
});

test("an example is appended to existing query text after one space", () => {
  assert.equal(appendToQuery("status_code >= 500", 'method = "POST"'), 'status_code >= 500 method = "POST"');
});

test("no extra space is added when the query text already ends in whitespace", () => {
  assert.equal(appendToQuery("status_code >= 500 ", 'method = "POST"'), 'status_code >= 500 method = "POST"');
});

test("the field list documents launchpad membership in its three forms", () => {
  const field = QUERY_FIELDS.find((f) => f.name === "launchpad");
  assert.ok(field, "launchpad field listed");
  assert.deepEqual(field.ops, ["=", "!=", ":"]);
  assert.equal(field.example, "launchpad:*");
  for (const form of ['launchpad = "<uuid>"', 'launchpad != "<uuid>"', "launchpad:*"]) {
    assert.ok(field.help.includes(form), `help mentions ${form}`);
  }
});

test("the field list documents id with = and != against a quoted UUID", () => {
  const field = QUERY_FIELDS.find((f) => f.name === "id");
  assert.ok(field, "id field listed");
  assert.deepEqual(field.ops, ["=", "!="]);
  assert.match(field.example, /^id = "[0-9a-f-]{36}"$/);
  for (const form of ['id = "<uuid>"', 'id != "<uuid>"']) assert.ok(field.help.includes(form), `help mentions ${form}`);
});

test("the field list documents status_code presence with :*", () => {
  const field = QUERY_FIELDS.find((f) => f.name === "status_code");
  assert.ok(field, "status_code field listed");
  assert.deepEqual(field.ops, ["=", "!=", "<", "<=", ">", ">=", ":"]);
  assert.deepEqual(field.values, { ":": ["*"] });
  assert.equal(field.example, "status_code >= 500");
  for (const form of ["status_code:*", "NOT status_code:*"]) {
    assert.ok(field.help.includes(form), `help mentions ${form}`);
  }
});

test("the field list documents in_scope with =, !=, true/false and bare forms", () => {
  const field = QUERY_FIELDS.find((f) => f.name === "in_scope");
  assert.ok(field, "in_scope field listed");
  assert.deepEqual(field.ops, ["=", "!="]);
  assert.equal(field.example, "in_scope = true");
  assert.deepEqual(field.values, { "=": ["true", "false"], "!=": ["true", "false"] });
  for (const form of ["in_scope", "in_scope = true", "NOT in_scope", "in_scope = false"]) {
    assert.ok(field.help.includes(form), `help mentions ${form}`);
  }
  assert.ok(!QUERY_REGEX.fields.includes("in_scope"), "in_scope is boolean, not a regex field");
});

test("every field regex takes is a query field", () => {
  const names = QUERY_FIELDS.map((f) => f.name);
  for (const name of QUERY_REGEX.fields) assert.ok(names.includes(name), name);
  assert.ok(QUERY_REGEX.fields.includes("status_code"));
  for (const name of ["metadata", "length", "grpc_status", "number", "id", "requested_at", "responded_at", "launchpad", "websocket", "finding.cvss_score"]) {
    assert.ok(!QUERY_REGEX.fields.includes(name), name);
  }
});

test("regex help says status_code matches its digits and needs anchoring", () => {
  assert.ok(QUERY_REGEX.help.includes('regex(status_code, "^(401|403|5\\\\d\\\\d)$")'));
  assert.ok(QUERY_REGEX.help.includes("204"));
  const field = QUERY_FIELDS.find((f) => f.name === "status_code");
  assert.ok(field.regexHelp.includes("In-flight pairs never match"));
});

test("an OR or a parenthesis inside a regex pattern is part of the pattern", () => {
  assert.ok(!hasTopLevelOr('regex(note, "TODO OR FIXME")'));
  assert.ok(!hasTopLevelOr('regex(path, "(a|b") note:*'));
  assert.ok(hasTopLevelOr('regex(path, "^/a") OR note:*'));
  assert.ok(hasQueryTerm('regex(path, "(a b)") note:*', "note:*"));
  assert.equal(toggleQueryTerm('regex(path, "^/v\\\\d+") AND note:*', "note:*"), 'regex(path, "^/v\\\\d+")');
});

test("searchesBodyText: bare text, body fields and regex on a body read body text", () => {
  for (const query of [
    "eyJhbGci",
    '"two words"',
    "NOT secret",
    "-secret",
    'host = "a.test" token',
    'response_body:"eyJ"',
    '-request_body:"pass"',
    'regex(response_body, "abc\\\\d")',
    'regex(request_body,"abc")',
    '(status_code >= 500 OR needle)',
  ]) {
    assert.ok(searchesBodyText(query), query);
  }
});

test("searchesBodyText: fields, heads, notes and regex on other fields don't", () => {
  for (const query of [
    "",
    'host = "*.acme.test"',
    "status_code >= 500 AND method=POST",
    'request_head:"authorization" note:"idor"',
    "launchpad:* NOT streamed:*",
    'metadata.extension = "workshop"',
    'regex(path, "^/v\\\\d+/")',
    'regex(note, "TODO OR FIXME") AND highlight = 1',
    '(host = "a" OR host = "b")',
    "in_scope",
    "NOT in_scope",
    "-in_scope",
    "in_scope = true",
    "in_scope != false",
  ]) {
    assert.ok(!searchesBodyText(query), query);
  }
  assert.ok(searchesBodyText('"in_scope"'), "quoted in_scope is still bare text");
});

test("the Messages modal's search keeps the Ledger's message terms, joined by OR", () => {
  assert.equal(messageSearchFrom("eyJhbGci", "websocket"), '"eyJhbGci"');
  assert.equal(messageSearchFrom("token secret", "stream"), '"token" OR "secret"');
  assert.equal(messageSearchFrom('websocket_message:"tok" host = "a.test"', "websocket"), '"tok"');
  assert.equal(messageSearchFrom('websocket_message:"tok"', "stream"), "");
  assert.equal(messageSearchFrom('regex(stream_message, "user_\\\\d+") NOT secret -other', "stream"), 'regex(payload, "user_\\\\d+")');
  assert.equal(messageSearchFrom('status_code >= 500 note:"idor" finding:"IDOR" websocket_message:*', "websocket"), "");
  assert.equal(messageSearchFrom("in_scope AND NOT in_scope", "websocket"), "");
  assert.equal(messageSearchFrom("in_scope token", "stream"), '"token"');
  assert.equal(messageSearchFrom('"in_scope"', "websocket"), '"in_scope"');
  assert.equal(messageSearchFrom("abc abc", "websocket"), '"abc"');
});

test("matched_in reads as the sources' names, in a fixed order", () => {
  assert.equal(matchedInLabel(["stream_message", "finding", "request_head"]), "Matched in request head, linked finding, stream messages");
  assert.equal(matchedInLabel([]), "");
  assert.equal(matchedInLabel(undefined), "");
});

test("matchTerms reads the terms that can match a field: positive bare text, its field's text and regex", () => {
  const request = ["request_head", "request_body"];
  assert.deepEqual(matchTerms("eyJhbGci", request), [{ text: "eyJhbGci" }]);
  assert.deepEqual(matchTerms('"Bearer abc" request_body:"pw" response_body:"x"', request), [{ text: "Bearer abc" }, { text: "pw" }]);
  assert.deepEqual(matchTerms('regex(request_head, "(?i)^get /v\\\\d+") regex(note, "abc")', request), [{ regex: "^get /v\\d+", flags: "i" }]);
  assert.deepEqual(matchTerms("ab", request), [], "bare text needs 3 characters");
  assert.deepEqual(matchTerms('finding:"IDOR"', ["finding"]), [{ text: "IDOR" }], "a field's text needs none");
});

test("matchTerms leaves out negated terms, comparisons, presence and patterns JavaScript can't read", () => {
  const fields = ["request_head", "request_body", "note"];
  assert.deepEqual(matchTerms("token -secret NOT other", fields), [{ text: "token" }]);
  assert.deepEqual(matchTerms('status_code >= 500 host = "a.test" note:* method="GET"', fields), []);
  assert.deepEqual(matchTerms('regex(request_body, "(?<=x)y") regex(request_body, "a(?P<n>b)c")', fields), [{ regex: "(?<=x)y", flags: "" }]);
  assert.deepEqual(matchTerms("Token token (TOKEN OR abc)", fields), [{ text: "TOKEN" }, { text: "abc" }], "one term per text, any case");
  assert.deepEqual(matchTerms("in_scope NOT in_scope -in_scope in_scope = true", fields), []);
  assert.deepEqual(matchTerms('in_scope "in_scope"', fields), [{ text: "in_scope" }]);
});

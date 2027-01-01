// Hosts-style waypoints parser, validator, server-error extractor, and
// CodeMirror StreamLanguage tokenizer. Mirrors Marasi's domain/waypoint_hosts.go.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import { syntaxTree } from "@codemirror/language";
import { parsed } from "../httpHighlight/testParse.js";
import { hostsLanguage } from "./editorExtensions.js";
import {
  normalizeWaypointText,
  parseServerWaypointErrors,
  validateWaypointsText,
} from "./hosts.js";
import { serviceError } from "../service/errors.js";

test("normalizeWaypointText converts CRLF and bare CR to LF", () => {
  assert.equal(normalizeWaypointText("a\r\nb\rc\n"), "a\nb\nc\n");
  assert.equal(normalizeWaypointText(""), "");
});

test("validates comments, blank lines, multi-host lines, optional ports, IPv6, and alias chains", () => {
  const input = [
    "# Lab targets",
    "",
    "10.0.0.5 lab-box # inline comment",
    "lab-box App.Internal api.internal",
    "127.0.0.1:8443 app.internal:443",
    "::1 ipv6.internal",
    "[2001:db8::1]:8443 ipv6-port.internal:443",
    "# 10.0.0.9 app.internal  (commented-out duplicate is ignored)",
  ].join("\r\n");

  const res = validateWaypointsText(input);
  assert.equal(res.valid, true);
  assert.deepEqual(res.errors, []);
  assert.equal(res.items.length, 6);
  // Preserves typed casing and sorts case-insensitively by hostname.
  assert.deepEqual(
    res.items.map((i) => `${i.hostname}->${i.override}`),
    [
      "api.internal->lab-box",
      "App.Internal->lab-box",
      "app.internal:443->127.0.0.1:8443",
      "ipv6-port.internal:443->[2001:db8::1]:8443",
      "ipv6.internal->::1",
      "lab-box->10.0.0.5",
    ],
  );
});

test("empty or comment-only text is valid with zero active waypoints", () => {
  for (const text of ["", "   \n\t\n", "# nothing active\n# 10.0.0.1 a.test"]) {
    const res = validateWaypointsText(text);
    assert.equal(res.valid, true);
    assert.deepEqual(res.items, []);
    assert.deepEqual(res.errors, []);
  }
});

test("rejects malformed lines with 1-based line numbers", () => {
  const input = [
    "10.0.0.5",
    "https://10.0.0.5 app.internal",
    "10.0.0.5 app.internal/path",
    "10.0.0.5 *.internal",
    "10.0.0.5 app.internal:0",
    "10.0.0.5 app.internal:70000",
    "127.0.0.999 app.internal",
    "[::1 app.internal",
    "2001:db8::1%eth0 app.internal",
    "10.0.0.5 -bad.internal",
    "1.2.3.4::1 app.internal",
    "1.2.3.4:: app.internal",
    "[1.2.3.4::1]:443 app.internal",
  ].join("\n");

  const res = validateWaypointsText(input);
  assert.equal(res.valid, false);
  assert.deepEqual(
    res.errors.map((e) => e.line),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13],
  );
  assert.match(res.errors[0].message, /10\.0\.0\.5/);
  assert.match(res.errors[1].message, /scheme/i);
  assert.match(res.errors[4].message, /port/i);
  assert.match(res.errors[5].message, /port/i);
  assert.match(res.errors[10].message, /IPv6/i);
  assert.match(res.errors[11].message, /IPv6/i);
  assert.match(res.errors[12].message, /IPv6/i);
});

test("accepts valid embedded IPv4 on the right side of IPv6 literals", () => {
  const res = validateWaypointsText(
    "::ffff:192.0.2.128 v4mapped.internal\n[::ffff:192.0.2.128]:443 v4mapped-port.internal:443\n",
  );
  assert.equal(res.valid, true);
  assert.deepEqual(res.errors, []);
});

test("rejects case-insensitive duplicate match keys naming both lines", () => {
  const input = [
    "10.0.0.5 App.Internal",
    "# comment",
    "10.0.0.6 app.internal",
    "10.0.0.7 dup.test DUP.TEST",
  ].join("\n");

  const res = validateWaypointsText(input);
  assert.equal(res.valid, false);
  assert.equal(res.errors.length, 2);
  assert.equal(res.errors[0].line, 3);
  assert.match(res.errors[0].message, /duplicate/i);
  assert.match(res.errors[0].message, /line 1/);
  assert.equal(res.errors[1].line, 4);
  assert.match(res.errors[1].message, /line 4/);
});

test("rejects self-loops and multi-hop cycles naming the cycle and lines", () => {
  const selfLoop = validateWaypointsText("APP.INTERNAL app.internal");
  assert.equal(selfLoop.valid, false);
  assert.equal(selfLoop.errors.length, 1);
  assert.equal(selfLoop.errors[0].line, 1);
  assert.match(selfLoop.errors[0].message, /self-loop/i);
  assert.match(selfLoop.errors[0].message, /app\.internal -> app\.internal/);

  const multiHop = validateWaypointsText("b.internal a.internal\n# spacer\na.internal b.internal");
  assert.equal(multiHop.valid, false);
  assert.equal(multiHop.errors.length, 1);
  assert.equal(multiHop.errors[0].line, 3);
  assert.match(multiHop.errors[0].message, /cycle/i);
  assert.match(multiHop.errors[0].message, /lines 1, 3/);
});

test("allows exact-port hop that breaks out of a host-only chain without cycling", () => {
  // app.internal:443 -> lab.internal:8443 -> 10.0.0.5:8443 (no cycle)
  const res = validateWaypointsText(
    "lab.internal:8443 app.internal:443\n10.0.0.5 lab.internal\napp.internal lab.internal:9999",
  );
  assert.equal(res.valid, true);
  assert.deepEqual(res.errors, []);
});

test("parseServerWaypointErrors extracts structured line errors from invalid_waypoint_request", () => {
  const err = serviceError({
    method: "PUT",
    path: "/waypoint/text",
    status: 400,
    body: {
      error: "invalid_waypoint_request",
      message: 'line 2: duplicate waypoint "APP.INTERNAL" (first defined on line 1)',
      errors: [{ line: 2, message: 'duplicate waypoint "APP.INTERNAL" (first defined on line 1)' }],
    },
  });
  assert.deepEqual(parseServerWaypointErrors(err), [
    { line: 2, message: 'duplicate waypoint "APP.INTERNAL" (first defined on line 1)' },
  ]);
  assert.deepEqual(parseServerWaypointErrors(new Error("boom")), []);
});

test("hostsLanguage highlights comments, override tokens, and hostnames", () => {
  const doc = "# header\n10.0.0.5 app.internal api.internal:443 # inline\n[::1]:8443 ipv6.internal";
  const state = parsed(EditorState.create({ doc, extensions: [hostsLanguage] }));
  const tokens = [];
  syntaxTree(state).iterate({
    enter(node) {
      if (node.name === "Document") return;
      tokens.push([node.name, doc.slice(node.from, node.to)]);
    },
  });
  assert.ok(tokens.some(([name, text]) => name === "comment" && text === "# header"));
  assert.ok(tokens.some(([name, text]) => name === "comment" && text === "# inline"));
  // Override tokens get a distinct style from hostname tokens.
  const overrideTok = tokens.find(([, text]) => text === "10.0.0.5");
  const hostTok = tokens.find(([, text]) => text === "app.internal");
  const ipv6Tok = tokens.find(([, text]) => text === "[::1]:8443");
  assert.ok(overrideTok && hostTok && ipv6Tok);
  assert.notEqual(overrideTok[0], hostTok[0]);
  assert.equal(overrideTok[0], ipv6Tok[0]);
});

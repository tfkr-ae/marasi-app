import { test } from "node:test";
import assert from "node:assert/strict";
import { hostOf, launchBody, parseTarget, sendProblem } from "./sending.js";

test("a typed target reads as a host and port", () => {
  assert.deepEqual(parseTarget("10.0.0.5:8443"), { host: "10.0.0.5", port: 8443, tls: null });
  assert.deepEqual(parseTarget("  origin.test "), { host: "origin.test", port: null, tls: null });
});

test("a URL reads as its host, port and TLS", () => {
  assert.deepEqual(parseTarget("https://a.test/login?next=/x#top"), { host: "a.test", port: null, tls: true });
  assert.deepEqual(parseTarget("http://user:p%40ss@a.test:8080/x@y"), { host: "a.test", port: 8080, tls: false });
  assert.deepEqual(parseTarget("wss://a.test?x=1"), { host: "a.test", port: null, tls: true });
  assert.deepEqual(parseTarget("HTTPS://[2001:db8::1]:9443/"), { host: "2001:db8::1", port: 9443, tls: true });
});

test("an IPv6 target reads with or without brackets", () => {
  assert.deepEqual(parseTarget("[::1]:443"), { host: "::1", port: 443, tls: null });
  assert.deepEqual(parseTarget("[::1]"), { host: "::1", port: null, tls: null });
  assert.deepEqual(parseTarget("2001:db8::1"), { host: "2001:db8::1", port: null, tls: null });
});

test("what is no host and port doesn't read", () => {
  for (const text of ["", " ", "a b", "a.test:", "a.test:0", "a.test:65536", "a.test:x", "a.test/x", "a:1:2", "[::1", "[a.test]:1", "[::zz]", "u@a.test", "ftp://a.test", "https://"]) {
    assert.equal(parseTarget(text), null, JSON.stringify(text));
  }
});

test("the request's host is its Host or :authority, from the head alone", () => {
  assert.equal(hostOf("GET / HTTP/1.1\r\nAccept: */*\r\nhost:  a.test:8080\r\n\r\n"), "a.test:8080");
  assert.equal(hostOf("GET / HTTP/2\n:authority: b.test\n\n"), "b.test");
  assert.equal(hostOf("GET / HTTP/1.1\r\nHost: \r\n\r\n"), "");
  assert.equal(hostOf("POST / HTTP/1.1\r\nX: y\r\n\r\nHost: body.test"), "");
  assert.equal(hostOf(undefined), "");
});

const RAW = "GET / HTTP/1.1\r\nHost: a.test:8443\r\n\r\n";
const RAW_B64 = "R0VUIC8gSFRUUC8xLjENCkhvc3Q6IGEudGVzdDo4NDQzDQoNCg==";
const body = (send, useHttps = true, raw = RAW) => launchBody({ raw, useHttps, send });

test("a launch without send settings names only its scheme", () => {
  assert.deepEqual(body(null), { raw: RAW_B64, scheme: "https" });
  assert.deepEqual(body({}, false), { raw: RAW_B64, scheme: "http" });
  assert.deepEqual(body({ target: "  ", sni: " " }), { raw: RAW_B64, scheme: "https" });
});

test("a typed target is sent with TLS from the draft, and no scheme", () => {
  assert.deepEqual(body({ target: "10.0.0.5:9001" }, false), { raw: RAW_B64, target: { host: "10.0.0.5", port: 9001, tls: false } });
  assert.deepEqual(body({ target: "[::1]:9443", sni: "front.test" }), {
    raw: RAW_B64,
    target: { host: "::1", port: 9443, tls: true, sni: "front.test" },
  });
});

test("a target without a port leaves the port to Marasi", () => {
  assert.deepEqual(body({ target: "origin.test" }).target, { host: "origin.test", tls: true });
});

test("an SNI alone goes to the request's host, and only over TLS", () => {
  assert.deepEqual(body({ sni: "front.test" }).target, { host: "a.test", port: 8443, tls: true, sni: "front.test" });
  assert.deepEqual(body({ sni: "front.test" }, false), { raw: RAW_B64, scheme: "http" });
  assert.deepEqual(body({ target: "b.test", sni: "front.test" }, false).target, { host: "b.test", tls: false });
});

test("a problem names its field", () => {
  const problem = (send, useHttps = true, raw = RAW) => sendProblem({ raw, useHttps, send });
  assert.equal(problem(null), null);
  assert.equal(problem({ target: "a.test:1", sni: "b.test" }), null);
  assert.deepEqual(problem({ target: "a b" }), { field: "target", text: "Not a host:port" });
  assert.deepEqual(problem({ sni: "a b" }), { field: "sni", text: "Not a server name" });
  assert.equal(problem({ sni: "a b" }, false), null, "SNI isn't sent without TLS");
  assert.deepEqual(problem({ sni: "a.test" }, true, "GET / HTTP/1.1\r\n\r\n"), { field: "target", text: "No Host to follow" });
});

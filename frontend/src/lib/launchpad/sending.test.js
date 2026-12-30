import { test } from "node:test";
import assert from "node:assert/strict";
import { hostOf, launchBody, launchURL, lengthGap, parseTarget, readTime, sendProblem } from "./sending.js";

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

test("a raw launch names its mode and always a target, the Host's when none is typed", () => {
  assert.deepEqual(body({ raw: true }), { raw: RAW_B64, mode: "raw", target: { host: "a.test", port: 8443, tls: true } });
  assert.deepEqual(body({ raw: true, target: "10.0.0.5:9001" }, false), { raw: RAW_B64, mode: "raw", target: { host: "10.0.0.5", port: 9001, tls: false } });
  assert.deepEqual(sendProblem({ raw: "hello", useHttps: false, send: { raw: true } }), { field: "target", text: "No Host to follow" });
  assert.equal(sendProblem({ raw: "hello", useHttps: false, send: { raw: true, target: "a.test:1" } }), null);
});

test("the read time goes with a raw launch alone: none settles, 0 only writes", () => {
  assert.equal("read_timeout_ms" in body({ raw: true, wait: "" }), false);
  assert.equal(body({ raw: true, wait: "0" }).read_timeout_ms, 0);
  assert.equal(body({ raw: true, wait: "1500" }).read_timeout_ms, 1500);
  assert.deepEqual(body({ wait: "1500" }), { raw: RAW_B64, scheme: "https" });
});

test("a read time is digits, however it is typed", () => {
  assert.equal(readTime(" 1,500 ms"), "1500");
  assert.equal(readTime("007"), "7");
  assert.equal(readTime("000"), "0");
  assert.equal(readTime("abc"), "");
  assert.equal(readTime("123456789"), "1234567");
});

test("ALPN goes in order with a raw launch over TLS, and empty leaves Marasi's own offer", () => {
  const alpn = (typed, useHttps = true, raw = true) => body({ raw, target: "a.test", alpn: typed }, useHttps).target.alpn;
  assert.equal(alpn(" "), undefined);
  assert.deepEqual(alpn("h2, http/1.1"), ["h2", "http/1.1"]);
  assert.deepEqual(alpn("http/1.1 h2,"), ["http/1.1", "h2"]);
  assert.deepEqual(alpn(" none "), []);
  assert.equal(alpn("h2", false), undefined);
  assert.equal(alpn("h2", true, false), undefined);
});

test("an ALPN name Marasi would refuse is a problem, where it would be sent", () => {
  const problem = (alpn, useHttps = true, raw = true) => sendProblem({ raw: RAW, useHttps, send: { raw, alpn } });
  assert.deepEqual(problem("h2,é"), { field: "alpn", text: "Not a protocol list" });
  assert.deepEqual(problem("a".repeat(256)), { field: "alpn", text: "Not a protocol list" });
  assert.equal(problem("h2,http/1.1"), null);
  assert.equal(problem("é", false), null);
  assert.equal(problem("é", true, false), null);
});

const bytes = (text) => new TextEncoder().encode(text);

test("a wrong Content-Length is found, by bytes and past the first empty line", () => {
  const request = (length, body) => bytes(`POST / HTTP/1.1\r\nHost: a.test\r\nContent-Length: ${length}\r\n\r\n${body}`);
  assert.deepEqual(lengthGap(request(6, "x=1&y=2&filler=abcdefghijklmn")), { declared: "6", actual: 29 });
  assert.equal(lengthGap(request(4, "é\r\n")), null);
  assert.deepEqual(lengthGap(request(2, "")), { declared: "2", actual: 0 });
  assert.equal(lengthGap(bytes("GET / HTTP/1.1\r\nHost: a.test\r\n\r\n")), null);
  assert.equal(lengthGap(bytes("POST / HTTP/1.1\r\nContent-Length: 5\r\n")), null, "no body yet");
  assert.equal(lengthGap(bytes("POST / HTTP/1.1\n\nContent-Length: 5")), null, "only the head's counts");
});

test("of two lengths, the wrong one shows, and bytes that aren't text count as they are", () => {
  assert.deepEqual(lengthGap(bytes("POST / HTTP/1.1\nContent-Length: 2\ncontent-length : 7\n\nab")), { declared: "7", actual: 2 });
  assert.equal(lengthGap(new Uint8Array([...bytes("P / HTTP/1.1\r\nContent-Length: 3\r\n\r\n"), 0xad, 0x9c, 0xf5])), null);
});

test("a launch's URL is where it connects, with the request's path and no query", () => {
  const url = (raw, rest = {}) => launchURL({ raw, useHttps: true, ...rest });
  const raw = "GET /a/b?next=/x HTTP/1.1\r\nHost: a.test:8443\r\n\r\n";
  assert.equal(url(raw), "https://a.test:8443/a/b");
  assert.equal(url(raw, { useHttps: false, send: { target: "[::1]:80" } }), "http://[::1]:80/a/b");
  assert.equal(url(raw, { send: { target: "b.test" }, connection: { Host: "c.test", Port: 81, TLS: false } }), "http://c.test:81/a/b");
  assert.equal(url("GET /h2 HTTP/2\n:authority: b.test\n\n"), "https://b.test/h2");
  assert.equal(url("GET http://a.test/abs?q HTTP/1.1\nHost: b.test\n\n"), "https://b.test/abs");
  // What a raw launch may hold still makes a URL Marasi can parse.
  assert.equal(url("GET /%zz/%41#f HTTP/1.1\nHost: a.test\n\n"), "https://a.test/%25zz/%41%23f");
  assert.equal(url("junk\nHost: a.test\n\n"), "https://a.test/");
  assert.equal(url("GET / HTTP/1.1\n\n"), null);
});

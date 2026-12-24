import { test } from "node:test";
import assert from "node:assert/strict";
import { howText, sentHow } from "./entrySent.js";

const details = (Metadata, { Scheme = "https", Host = "a.test", Response = { StatusCode: 200 } } = {}) => ({ Request: { Scheme, Host, Raw: "" }, Response, Metadata });
const text = (...args) => howText(sentHow(details(...args)));

test("a plain entry reads as HTTP to its host", () => {
  assert.equal(text({}), "HTTP · a.test · TLS");
  assert.equal(text({}, { Scheme: "http", Host: "a.test:8080" }), "HTTP · a.test:8080");
  assert.equal(sentHow(details({})).plain, true);
});

test("an entry to a target names it in full, IPv6 in brackets", () => {
  assert.equal(text({ target: { host: "::1", port: 8080, tls: false } }), "HTTP · [::1]:8080");
  assert.equal(text({ target: { host: "10.0.0.5", port: 443, tls: true, sni: "front.test" } }), "HTTP · 10.0.0.5:443 · TLS · SNI front.test");
  assert.equal(sentHow(details({ target: { host: "::1", port: 8080, tls: false } })).plain, false);
});

test("ALPN is what was offered, then what the origin chose once that is known", () => {
  const raw = (alpn, chose) => ({ raw: true, target: { host: "o.test", port: 443, tls: true, alpn }, ...(chose === undefined ? {} : { negotiated_alpn: chose }) });
  assert.equal(text(raw(["h2", "http/1.1"], "h2")), "Raw · o.test:443 · TLS · ALPN h2,http/1.1 → h2");
  assert.equal(text(raw(["h2"], "")), "Raw · o.test:443 · TLS · ALPN h2 → none");
  assert.equal(text(raw([], "")), "Raw · o.test:443 · TLS · ALPN none");
  assert.equal(text(raw(["h2"])), "Raw · o.test:443 · TLS · ALPN h2", "a failed connection chose nothing");
  assert.equal(text(raw(undefined)), "Raw · o.test:443 · TLS");
});

test("a raw entry says when its reply isn't HTTP, and not when there is none", () => {
  const metadata = { raw: true, target: { host: "o.test", port: 80, tls: false } };
  assert.equal(text(metadata, { Response: { StatusCode: 0 } }), "Raw · o.test:80 · reply isn't HTTP");
  assert.equal(text(metadata, { Response: null }), "Raw · o.test:80");
});

test("details that aren't read yet say nothing", () => {
  assert.equal(sentHow(undefined), null);
  assert.equal(sentHow({ Request: { ID: "a", Scheme: "http" }, Response: null, Metadata: {} }), null, "a request from the stream");
});

test("an entry sent over a connection names it, or says that it closed", () => {
  const how = sentHow(details({ connection_id: "c1", target: { host: "a.test", port: 80, tls: false } }));
  assert.equal(howText(how, { Name: "a.test:80#2" }), "HTTP · a.test:80 · over a.test:80#2");
  assert.equal(howText(how), "HTTP · a.test:80 · over a closed connection");
});

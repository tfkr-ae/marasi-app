import { test } from "node:test";
import assert from "node:assert/strict";
import { aboutText, connectionRefusal, kindText, reopenBody, settledALPN, stateText } from "./connections.js";
import { isHTTP2 } from "./sending.js";

test("a connection's state says why it closed, in Marasi's five reasons", () => {
  const closed = (Reason) => stateText({ State: "closed", Reason });
  assert.equal(stateText({ State: "open", Reason: "" }), "Open");
  assert.equal(closed("user"), "Disconnected");
  assert.equal(closed("origin_closed"), "Closed by the origin");
  assert.equal(closed("route_swapped"), "Closed: upstream proxy changed");
  assert.equal(closed("cancelled"), "Closed by the cancel");
  assert.equal(closed("interrupted"), "Closed: Marasi stopped it");
  assert.equal(closed("something_new"), "Closed");
});

test("what a connection speaks, and the ALPN it settled on", () => {
  assert.equal(kindText({ TLS: true, Protocol: "h2" }), "TLS · HTTP/2");
  assert.equal(kindText({ TLS: false, Protocol: "" }), "");
  assert.equal(settledALPN({ ALPN: null, Chose: "" }), "");
  assert.equal(settledALPN({ ALPN: [], Chose: "" }), "none");
  assert.equal(settledALPN({ ALPN: ["h2", "http/1.1"], Chose: "h2" }), "h2,http/1.1 → h2");
  assert.equal(settledALPN({ ALPN: ["h2"], Chose: "" }), "h2 → none");
});

test("busy and closed refusals are short, and any other is left to the caller", () => {
  assert.equal(connectionRefusal({ code: "connection_busy" }), "Connection busy");
  assert.equal(connectionRefusal({ code: "connection_closed" }), "Connection closed");
  assert.equal(connectionRefusal(new Error("x")), null);
});

test("an HTTP/2 request is one whose first line ends in HTTP/2, as Marasi reads it", () => {
  assert.equal(isHTTP2("GET / HTTP/2\r\nHost: a\r\n\r\n"), true);
  assert.equal(isHTTP2("GET / HTTP/2\nHost: a\n\n"), true);
  assert.equal(isHTTP2("GET / HTTP/2 \nHost: a\n\n"), false);
  assert.equal(isHTTP2("GET / HTTP/1.1\nX: HTTP/2\n\n"), false);
  assert.equal(isHTTP2(undefined), false);
});

test("a line about a connection has its address only when its name says something else", () => {
  const connection = { Host: "::1", Port: 443, TLS: true, Protocol: "h2", State: "open", Name: "[::1]:443#2" };
  assert.equal(aboutText(connection), "Open · TLS · HTTP/2");
  assert.equal(aboutText({ ...connection, Name: "edge", State: "closed", Reason: "origin_closed" }), "[::1]:443 · Closed by the origin · TLS · HTTP/2");
  assert.equal(aboutText({ ...connection, Name: "[::1]:4430", TLS: false, Protocol: "" }), "[::1]:443 · Open");
});

test("a connection opens again with the settings it has, an empty ALPN list too", () => {
  const plain = { Host: "a.test", Port: 80, TLS: false, SNI: "", ALPN: null, Protocol: "", Name: "a.test:80" };
  assert.deepEqual(reopenBody(plain), { host: "a.test", port: 80, tls: false, name: "a.test:80" });
  assert.deepEqual(reopenBody({ ...plain, TLS: true, SNI: "front.test", ALPN: [], Protocol: "h2" }), {
    host: "a.test", port: 80, tls: true, sni: "front.test", alpn: [], protocol: "h2", name: "a.test:80",
  });
});

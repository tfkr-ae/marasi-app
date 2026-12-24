import { test } from "node:test";
import assert from "node:assert/strict";
import { alpnText, connectionRefusal, kindText, stateText } from "./connections.js";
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
  assert.equal(alpnText({ ALPN: null, Chose: "" }), "");
  assert.equal(alpnText({ ALPN: [], Chose: "" }), "none");
  assert.equal(alpnText({ ALPN: ["h2", "http/1.1"], Chose: "h2" }), "h2,http/1.1 → h2");
  assert.equal(alpnText({ ALPN: ["h2"], Chose: "" }), "h2 → none");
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

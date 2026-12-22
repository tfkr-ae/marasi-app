import assert from "node:assert/strict";
import { test } from "node:test";
import { get } from "svelte/store";
import { createPaneToggle } from "./paneToggles.js";

test("each side follows the default until it is set", () => {
  const wrap = createPaneToggle(true);
  assert.deepEqual(get(wrap), { request: true, response: true });
  wrap.setDefault(false);
  assert.deepEqual(get(wrap), { request: false, response: false });
});

test("turning the response off leaves the request alone", () => {
  const prettify = createPaneToggle(true);
  prettify.toggle("response");
  assert.deepEqual(get(prettify), { request: true, response: false });
  prettify.set("response", true);
  prettify.set("request", false);
  assert.deepEqual(get(prettify), { request: false, response: true });
});

test("a new default clears every override", () => {
  const prettify = createPaneToggle(true);
  prettify.set("response", false);
  prettify.setDefault(true);
  assert.deepEqual(get(prettify), { request: true, response: true });
  prettify.set("request", true);
  prettify.setDefault(false);
  assert.deepEqual(get(prettify), { request: false, response: false });
});

test("toggling no side turns both off when both are on, and else both on", () => {
  const wrap = createPaneToggle(true);
  wrap.toggle(null);
  assert.deepEqual(get(wrap), { request: false, response: false });
  wrap.set("request", true);
  wrap.toggle(null);
  assert.deepEqual(get(wrap), { request: true, response: true });
});

test("editors that are neither side follow both sides when they agree, else the default", () => {
  const wrap = createPaneToggle(true);
  wrap.toggle("response");
  assert.equal(get(wrap.shared), true);
  wrap.toggle("request");
  assert.equal(get(wrap.shared), false);
  wrap.setDefault(true);
  assert.equal(get(wrap.shared), true);
});

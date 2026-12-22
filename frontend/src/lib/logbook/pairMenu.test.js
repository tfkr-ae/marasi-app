import { test } from "node:test";
import assert from "node:assert/strict";
import { copyText, pairMenuFor, pairOfDetails } from "./pairMenu.js";

const details = {
  Request: { Number: 7, Scheme: "https", Method: "POST", Host: "example.com", Path: "/login", Raw: "POST /login HTTP/1.1\nHost: example.com\n\nu=a" },
  Response: { StatusCode: 200, Raw: "HTTP/1.1 200 OK\n\n" },
  Metadata: {},
};
const pair = pairOfDetails(42, details);
const ids = (items) => items.map((item) => (item === "sep" ? item : item.id));

test("the pair row comes from the full read", () => {
  assert.equal(pairOfDetails(1, undefined), null);
  assert.equal(pair.ID, 42);
  assert.equal(pair.Number, 7);
  assert.equal(pair.StatusCode, 200);
});

test("the menu offers Launchpad, Copy, browser view, Drawing, CyberChef and the records", () => {
  const items = pairMenuFor(pair, { findings: [{ ID: 3, Title: "XSS", Requests: [42] }] });
  assert.deepEqual(ids(items), ["launchpad", "sep", "copy", "browser-view", "drawing", "chef", "sep", "finding", "testcase"]);
  assert.equal(items.find((item) => item.id === "finding").badge, 1);
  assert.deepEqual(items.find((item) => item.id === "chef").action, { type: "send-to-chef", target: "new" });
});

test("Messages leads when it applies; in a modal the records and without CyberChef its item are left out", () => {
  const items = pairMenuFor(pair, { messages: true, records: false, chef: false });
  assert.deepEqual(ids(items), ["messages", "sep", "launchpad", "sep", "copy", "browser-view", "drawing"]);
});

test("with no response, its copy and the browser view are off", () => {
  const items = pairMenuFor({ ...pair, StatusCode: 0 });
  const copy = items.find((item) => item.id === "copy");
  assert.equal(copy.sub.find((item) => item.id === "c-res").disabled, true);
  assert.equal(items.find((item) => item.id === "browser-view").hint, "No response yet");
});

test("the copies come from the read", () => {
  assert.equal(copyText("url", pair, details), "https://example.com/login");
  assert.equal(copyText("request", pair, details), details.Request.Raw);
  assert.match(copyText("curl", pair, details), /^curl -X POST 'https:\/\/example.com\/login'/);
});

test("the request and response copies take the text on show; the cURL command and a missing text take the read", () => {
  const shown = { request: "shown request", response: "" };
  const textFor = (side, raw) => shown[side] || raw;
  assert.equal(copyText("request", pair, details, textFor), "shown request");
  assert.equal(copyText("response", pair, details, textFor), details.Response.Raw);
  assert.equal(copyText("curl", pair, details, textFor), copyText("curl", pair, details));
});

import test from "node:test";
import assert from "node:assert/strict";
import { artifactTip, requestTip } from "./evidenceFold.js";

test("a folded request row's tooltip is its method, host, path and status", () => {
  const pair = { Request: { Number: 12, Method: "POST", Host: "shop.test", Path: "/cart?id=3" }, Response: { StatusCode: 403 } };
  assert.equal(requestTip(pair), "POST shop.test/cart?id=3 → 403");
});

test("a pair with no response yet has no status in its tooltip", () => {
  assert.equal(requestTip({ Request: { Method: "GET", Host: "a.test", Path: "/" }, Response: null }), "GET a.test/");
});

test("a folded Artifact's tooltip is its filename and size", () => {
  assert.equal(artifactTip({ ID: 1, Filename: "poc.png", Size: 2048 }), "poc.png (2 KB)");
});

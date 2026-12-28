import { test } from "node:test";
import assert from "node:assert/strict";
import { missingKeys, nonDefault, numberOf, reviewedSettings } from "./settings.js";

const declared = [
  { key: "webhook", type: "text", default: "" },
  { key: "size", type: "number", default: 512, min: 1 },
  { key: "auto", type: "boolean", default: true },
];
const defaults = { webhook: "", size: 512, auto: true };

test("only declared values that differ from their default are saved", () => {
  assert.deepEqual(nonDefault(declared, { webhook: "", size: 0.5, auto: false, old: 1 }), { size: 0.5, auto: false });
});

test("an approval saves what was reviewed: every value the project had, one that was reset too, and nothing for defaults", () => {
  const saved = { ...defaults, webhook: "https://theirs.example", size: 2048 };
  assert.deepEqual(reviewedSettings(declared, saved, { ...saved, webhook: "", auto: false }), { webhook: "", size: 2048, auto: false });
  assert.equal(reviewedSettings(declared, defaults, defaults), undefined);
});

test("a typed number stays within its limits, and one that isn't a number changes nothing", () => {
  const limits = { min: 1, max: 8 };
  assert.deepEqual(["5", "0", "12", "2.5", "", "x"].map((text) => numberOf(limits, text, 3)), [5, 1, 8, 2.5, 3, 3]);
  assert.equal(numberOf({}, "-40", 3), -40);
});

test("a declared key is missing until it is saved, and not while that isn't known", () => {
  const manifest = { secrets: [{ key: "A", label: "A" }, { key: "B", label: "B" }] };
  assert.deepEqual(missingKeys({ manifest, savedKeys: ["B", "OLD"] }).map((k) => k.key), ["A"]);
  assert.deepEqual(missingKeys({ manifest, savedKeys: null }), []);
  assert.deepEqual(missingKeys({ manifest: null, savedKeys: [] }), []);
});

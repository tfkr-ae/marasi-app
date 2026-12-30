import { test } from "node:test";
import assert from "node:assert/strict";
import { launchWarning, runWarning } from "./scopeWarning.js";

const rule = { scheme: "", host: "(.*\\.)?other\\.test", port: "", path: "" };

test("a launch asks only when scope is on and its URL is out", () => {
  const check = { scopeEnabled: true, inScope: false, testedUrl: "https://x.other.test/a", rule };
  assert.equal(launchWarning(check).body, "https://x.other.test/a is out of scope: excluded by *.other.test.");
  assert.match(launchWarning({ ...check, rule: null }).body, /no rule includes it/);
  assert.equal(launchWarning({ ...check, inScope: true }), null);
  assert.equal(launchWarning({ ...check, scopeEnabled: false }), null);
});

const run = (extra) => ({ enabled: true, complete: true, reason: "", checked: 1, outOfScope: 0, examples: [], ...extra });
const example = { url: "https://other.test/a", rule: null };

test("a run asks about the URLs that are out of scope", () => {
  assert.equal(runWarning(run({ outOfScope: 1, examples: [example] })).body, "The run goes to https://other.test/a (no rule includes it).");
  assert.equal(
    runWarning(run({ checked: 1200, outOfScope: 12, examples: [example] })).body,
    "12 of 1,200 URLs are out of scope, such as https://other.test/a (no rule includes it).",
  );
});

test("a run Marasi couldn't check whole asks even with none found out of scope", () => {
  const partial = run({ complete: false, reason: "wordlist_error" });
  assert.equal(runWarning(partial).body, "A wordlist couldn't be read.");
  assert.equal(
    runWarning({ ...partial, reason: "time_limit", outOfScope: 1, examples: [example] }).body,
    "At least 1 URL is out of scope, https://other.test/a (no rule includes it). The run is too large to check in full.",
  );
  assert.ok(runWarning({ ...partial, reason: "a_later_reason" }).body);
});

test("a run in scope, with scope off, or on a Marasi that can't say asks nothing", () => {
  assert.equal(runWarning(run()), null);
  assert.equal(runWarning(run({ enabled: false, complete: false, outOfScope: 3 })), null);
  assert.equal(runWarning(null), null);
});

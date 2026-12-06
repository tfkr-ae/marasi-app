import { test } from "node:test";
import assert from "node:assert/strict";
import { pageName, windowTitle } from "./windowTitle.js";

test("the title reads project — connection — page", () => {
  assert.equal(
    windowTitle({ project: "acme-pentest", connection: "VPS", page: "Logbook" }),
    "acme-pentest — VPS — Logbook",
  );
});

test("while connecting, before a project, the title leaves the project out", () => {
  assert.equal(windowTitle({ project: null, connection: "VPS", page: "Ledger" }), "VPS — Ledger");
  assert.equal(windowTitle({ project: "", connection: "Local" }), "Local");
});

test("with nothing known the title is the app's name", () => {
  assert.equal(windowTitle({}), "Marasi");
  assert.equal(windowTitle({ project: null, connection: "", page: undefined }), "Marasi");
});

test("the page is named as the rail names it", () => {
  assert.equal(pageName("/"), "Home");
  assert.equal(pageName("/logbook"), "Logbook");
  assert.equal(pageName("/interact"), "Interactsh");
  assert.equal(pageName("/settings"), "Settings");
});

test("an extension's page is named after the extension", () => {
  assert.equal(pageName("/extension/Param%20Miner"), "Param Miner");
});

test("a route the app doesn't name leaves the page out", () => {
  assert.equal(pageName("/nowhere"), null);
  assert.equal(pageName(undefined), null);
});

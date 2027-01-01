// How a connection's phase reads in the rail tile and the Connections modal.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  filePickerShown,
  openingUpdateAction,
  pagesHeld,
  phaseLabel,
  phaseTone,
  removeBlock,
  startupOffersConnections,
  startupOffersContinue,
  startupOffersProjectSwitch,
  startupOffersRetry,
  startupText,
  startupUpdateAction,
  whereText,
} from "./status.js";

test("the dot is green when connected, amber on the way, red when it failed", () => {
  assert.equal(phaseTone("connected"), "bg-success-500");
  for (const phase of ["starting", "connecting", "reconnecting", "project-changed"]) {
    assert.equal(phaseTone(phase), "bg-warning-500", phase);
  }
  assert.equal(phaseTone("failed"), "bg-error-500");
  assert.equal(phaseTone("auth-failed"), "bg-error-500");
  assert.equal(phaseTone("idle"), "bg-surface-400");
});

test("every phase has a label", () => {
  for (const phase of ["idle", "starting", "connecting", "connected", "reconnecting", "project-changed", "failed", "auth-failed", "stopped", "unpaired"]) {
    assert.notEqual(phaseLabel(phase), phase, phase);
  }
  assert.equal(phaseLabel("reconnecting"), "Reconnecting");
  assert.equal(phaseLabel("failed"), "Couldn't connect");
  assert.equal(phaseLabel("auth-failed"), "Password refused");
});

test("the local connection is this machine", () => {
  assert.equal(whereText({ kind: "local" }), "This machine");
});

test("a remote is its address", () => {
  assert.equal(whereText({ kind: "remote", url: "http://10.0.0.5:9000" }), "10.0.0.5:9000");
});

test("the native file picker shows only on the local connection", () => {
  assert.equal(filePickerShown({ kind: "local" }), true);
  assert.equal(filePickerShown({ kind: "remote", url: "http://10.0.0.5:9000" }), false);
});

test("a stopped connection reads Stopped, with a grey dot", () => {
  assert.equal(phaseLabel("stopped"), "Stopped");
  assert.equal(phaseTone("stopped"), "bg-surface-400");
});

test("the pages are held, dimmed and inert, while another project waits or Marasi is stopped", () => {
  assert.equal(pagesHeld("project-changed"), true);
  assert.equal(pagesHeld("stopped"), true);
  for (const phase of ["connected", "reconnecting", "starting", "failed"]) assert.equal(pagesHeld(phase), false, phase);
});

test("the start screen names the remote it's reaching", () => {
  const office = { id: "r1", kind: "remote", name: "Office", url: "http://10.0.0.5:9000" };
  assert.equal(startupText({ phase: "connecting", connection: office }), "Connecting to Office…");
  assert.equal(startupText({ phase: "failed", connection: office }), "Couldn't reach Office");
});

test("the start screen reads as before on Local", () => {
  const local = { id: "local", kind: "local", name: "Local" };
  assert.equal(startupText({ phase: "idle", connection: local }), "Starting…");
  assert.equal(startupText({ phase: "starting", connection: local }), "Starting Marasi…");
  assert.equal(startupText({ phase: "connecting", connection: local }), "Connecting to Marasi…");
  assert.equal(startupText({ phase: "connected", connection: local }), "Loading project…");
  assert.equal(startupText({ phase: "failed", connection: local }), "Couldn't reach Marasi");
  assert.equal(startupText({ phase: "auth-failed", connection: local }), "Password refused");
});

test("the start screen names a named local connection other than Local", () => {
  const work = { id: "local-abc", kind: "local", name: "Work", instance: "work" };
  assert.equal(startupText({ phase: "starting", connection: work }), "Connecting to Work…");
  assert.equal(startupText({ phase: "connecting", connection: work }), "Connecting to Work…");
  assert.equal(startupText({ phase: "failed", connection: work }), "Couldn't reach Work");
});

test("the start screen offers Connections… until the project loads, and after it fails", () => {
  for (const phase of ["starting", "connecting", "connected", "failed", "auth-failed"]) {
    assert.equal(startupOffersConnections(phase), true, phase);
  }
  for (const phase of ["idle"]) {
    assert.equal(startupOffersConnections(phase), false, phase);
  }
});

test("the start screen offers Retry after a failure, and once a first load is slow", () => {
  assert.equal(startupOffersRetry({ phase: "failed" }, false), true);
  assert.equal(startupOffersRetry({ phase: "connected" }, false), false);
  assert.equal(startupOffersRetry({ phase: "connected" }, true), true);
  assert.equal(startupOffersRetry({ phase: "connecting" }, true), false);
});

test("the start screen offers Switch project… when loading the project failed or is slow, not when the service wasn't reached", () => {
  assert.equal(startupOffersProjectSwitch({ phase: "failed", loadFailed: true }, false), true);
  assert.equal(startupOffersProjectSwitch({ phase: "connected" }, true), true);
  assert.equal(startupOffersProjectSwitch({ phase: "failed", loadFailed: false }, false), false);
  assert.equal(startupOffersProjectSwitch({ phase: "failed" }, false), false);
  assert.equal(startupOffersProjectSwitch({ phase: "connected" }, false), false);
  for (const phase of ["idle", "starting", "connecting", "auth-failed", "unpaired", "stopped"]) {
    assert.equal(startupOffersProjectSwitch({ phase }, true), false, phase);
  }
});

test("a failed first load names the project, not the connection", () => {
  const office = { id: "office", kind: "remote", name: "Office", url: "http://10.0.0.5:9000" };
  assert.equal(
    startupText({ phase: "failed", connection: office, project: "/w/acme.marasi", loadFailed: true }),
    "Couldn't load acme",
  );
  assert.equal(startupText({ phase: "failed", connection: office, project: null, loadFailed: true }), "Couldn't load the project");
  assert.equal(startupText({ phase: "failed", connection: office, project: "/w/acme.marasi" }), "Couldn't reach Office");
});

test("Remove waits for a switch away, then for a stop of the run the app owns", () => {
  assert.equal(removeBlock({ isActive: true, ownedRun: false }), "Switch away first");
  assert.equal(removeBlock({ isActive: true, ownedRun: true }), "Switch away first");
  assert.equal(removeBlock({ isActive: false, ownedRun: true }), "Stop it first");
  assert.equal(removeBlock({ isActive: false, ownedRun: false }), null);
});

test("the start screen offers Continue only after the project failed to load, and holds Retry during a CLI mismatch", () => {
  assert.equal(startupOffersContinue({ phase: "failed", loadFailed: true, project: "/p/a.marasi" }), true);
  assert.equal(startupOffersContinue({ phase: "failed", loadFailed: false, project: "/p/a.marasi" }), false);
  assert.equal(startupOffersContinue({ phase: "connected", loadFailed: false, project: "/p/a.marasi" }), false);
  const mismatch = { running: "01.11.2026", carried: "20.11.2026" };
  assert.equal(startupOffersRetry({ phase: "connected", cliMismatch: mismatch }, true), false);
  assert.equal(startupOffersProjectSwitch({ phase: "connected", cliMismatch: mismatch }, true), false);
  assert.equal(
    startupText({ phase: "connected", connection: { kind: "local", id: "local" }, cliMismatch: mismatch }),
    "Marasi version mismatch",
  );
});

test("a missing CLI reads as not installed, not as a failed connection", () => {
  const error = "finding the Marasi CLI: cli_missing (): the Marasi CLI isn't installed";
  assert.equal(phaseLabel("failed", error), "Not installed");
  assert.equal(phaseTone("failed", error), phaseTone("idle"));
  assert.equal(startupText({ phase: "failed", connection: { id: "local", kind: "local", name: "Local" }, error }), "Marasi CLI not found");
  assert.equal(phaseLabel("failed", "instance_failed (): x"), "Couldn't connect");
  assert.equal(phaseTone("failed", "instance_failed (): x"), "bg-error-500");
});

test("the start screen offers the app's update without a connection: a known one always, a check once stuck", () => {
  const idle = { Status: "idle" };
  const known = { Status: "available", Update: { Version: "30.12.2026" } };
  assert.equal(startupUpdateAction({ phase: "starting" }, known), "open");
  assert.equal(startupUpdateAction({ phase: "failed" }, known), "open");
  assert.equal(startupUpdateAction({ phase: "failed" }, idle), "check");
  assert.equal(startupUpdateAction({ phase: "auth-failed" }, idle), "check");
  assert.equal(startupUpdateAction({ phase: "connected", cliMismatch: {} }, idle), "check");
  assert.equal(startupUpdateAction({ phase: "connected" }, idle, { slow: true }), "check");
  assert.equal(startupUpdateAction({ phase: "connected" }, idle), null);
  assert.equal(startupUpdateAction({ phase: "starting" }, idle), null);
  assert.equal(startupUpdateAction({ phase: "failed" }, { Status: "unavailable" }), null);
  assert.equal(startupUpdateAction({ phase: "failed" }, known, { mobile: true }), null);

  assert.equal(openingUpdateAction(known), "open");
  assert.equal(openingUpdateAction(idle), "check");
  assert.equal(openingUpdateAction({ Status: "unavailable" }), null);
  assert.equal(openingUpdateAction(known, { mobile: true }), null);
});

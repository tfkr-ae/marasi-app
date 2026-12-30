import { test } from "node:test";
import assert from "node:assert/strict";
import { createEchoTracker } from "./ownWriteEcho.js";

test("suppresses echoes while in flight and within the post-write window, then expires", () => {
  let clock = 1000;
  const echo = createEchoTracker({ windowMs: 2000, now: () => clock });

  // Event arriving before HTTP response resolves is suppressed.
  const inFlight = echo.begin("k1");
  assert.equal(echo.take("k1"), true);
  assert.deepEqual(inFlight.done(), []);
  assert.equal(echo.take("k1"), false);

  // Event arriving after HTTP response resolves is suppressed within windowMs.
  const after = echo.begin("k2");
  after.done();
  clock += 500;
  assert.equal(echo.take("k2"), true);
  assert.equal(echo.take("k2"), false);

  // Unconsumed ticket expires after windowMs so later remote events are not dropped.
  const silent = echo.begin("k3");
  silent.done();
  clock += 2001;
  assert.equal(echo.take("k3"), false);
});

test("cancels failed writes and replays mismatched keys absorbed by a wildcard write", () => {
  const echo = createEchoTracker({ windowMs: 2000, now: () => 1000 });

  const failed = echo.begin("k1");
  failed.cancel();
  assert.equal(echo.take("k1"), false);

  // Wildcard absorbs an unrelated concurrent key; done(actual) returns the missed key and suppresses actual.
  const wild = echo.begin("*");
  assert.equal(echo.take("acme/other"), true);
  assert.deepEqual(wild.done("acme/mine"), ["acme/other"]);
  assert.equal(echo.take("acme/mine"), true);
  assert.equal(echo.take("acme/mine"), false);

  // Wildcard that fails returns any key it absorbed while in flight.
  const wildFail = echo.begin("*");
  assert.equal(echo.take("acme/other"), true);
  assert.deepEqual(wildFail.cancel(), ["acme/other"]);

  // clear() drops pending echoes.
  echo.begin("k4").done();
  echo.clear();
  assert.equal(echo.take("k4"), false);
});

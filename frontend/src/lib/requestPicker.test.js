import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequestPicker, PICKER_DELAY_MS, requestPickerQuery, searchRequests } from "./requestPicker.js";

test("the picker's text matches anywhere in the host or the path", () => {
  assert.equal(requestPickerQuery(""), "");
  assert.equal(requestPickerQuery("  login "), 'host = "*login*" OR path = "*login*"');
});

test("a whole number, with or without #, also finds the pair with that number", () => {
  assert.equal(requestPickerQuery("10"), 'number = 10 OR host = "*10*" OR path = "*10*"');
  assert.equal(requestPickerQuery(" #10 "), "number = 10");
});

test("quotes and backslashes in the picker's text can't break the query", () => {
  assert.equal(requestPickerQuery('a"b\\c'), 'host = "*abc*" OR path = "*abc*"');
});

test("a search reads the newest matching pairs of every content type as options", async () => {
  const calls = [];
  const queryTraffic = async (req) => {
    calls.push(req);
    return { Items: [{ ID: "p2", Number: 7, Method: "POST", Scheme: "https", Host: "a.test", Path: "/login" }] };
  };
  const options = await searchRequests(queryTraffic, "login");
  assert.deepEqual(calls, [
    { Query: 'host = "*login*" OR path = "*login*"', OrderBy: "number desc", Limit: 100, IgnoreExclusion: true },
  ]);
  assert.equal(options.length, 1);
  assert.equal(options[0].value, "p2");
  assert.equal(options[0].label, "#7 POST https://a.test/login");
});

test("a failed search rejects and createRequestPicker exposes an error instead of empty matches", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const quiet = console.error;
  console.error = () => {};
  try {
    await assert.rejects(
      () => searchRequests(async () => ({ QueryError: { Message: "bad" } }), "x"),
      /bad/,
    );
    await assert.rejects(
      () =>
        searchRequests(async () => {
          throw new Error("timeout");
        }, "x"),
      /timeout/,
    );

    let fail = true;
    const picker = createRequestPicker(async () => {
      if (fail) throw new Error("timeout");
      return [{ value: "p1" }];
    });
    let options;
    let error;
    picker.subscribe((v) => (options = v));
    picker.error.subscribe((v) => (error = v));

    picker.search("api");
    t.mock.timers.tick(PICKER_DELAY_MS);
    await Promise.resolve();
    await Promise.resolve();
    assert.deepEqual(options, []);
    assert.equal(error, "timeout");

    fail = false;
    picker.search("api2");
    t.mock.timers.tick(PICKER_DELAY_MS);
    await Promise.resolve();
    await Promise.resolve();
    assert.deepEqual(options, [{ value: "p1" }]);
    assert.equal(error, "");
    picker.cancel();
  } finally {
    console.error = quiet;
  }
});

test("a picker searches once typing pauses, and only the latest search lands", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const searched = [];
  const answers = {};
  const picker = createRequestPicker((text) => {
    searched.push(text);
    return new Promise((resolve) => (answers[text] = resolve));
  });
  let options;
  picker.subscribe((value) => (options = value));

  picker.search("lo");
  t.mock.timers.tick(PICKER_DELAY_MS - 50);
  picker.search("log");
  t.mock.timers.tick(PICKER_DELAY_MS);
  assert.deepEqual(searched, ["log"], "one search, for the text typing paused on");

  picker.search("logi");
  t.mock.timers.tick(PICKER_DELAY_MS);
  answers.logi([{ value: "b" }]);
  answers.log([{ value: "a" }]);
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(options, [{ value: "b" }], "an older search that lands late is dropped");

  picker.search("  ");
  assert.deepEqual(options, [], "blank text offers nothing at once");
  picker.cancel();
});

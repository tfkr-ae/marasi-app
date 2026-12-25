import assert from "node:assert/strict";
import { FORMATTERS } from "./formatters.js";

/** Returns a helper that checks how `format` lays out `source`, and idempotence. */
export function laysOutAs(format) {
  const run = FORMATTERS[format];
  return (source, ...expected) => {
    const pretty = run(source);
    assert.equal(pretty, expected.join("\n"));
    assert.equal(run(pretty), pretty);
  };
}

/** Runs a CodeMirror command against `state` and returns the next state. */
export function step(state, command) {
  let next = state;
  command({ state, dispatch: (tr) => (next = tr.state) });
  return next;
}

/** A timer advanced by hand via `wait(ms)`. */
export function handTimer() {
  const timers = new Set();
  const timer = {
    set: (run, ms) => {
      const entry = { run, ms };
      timers.add(entry);
      return entry;
    },
    clear: (entry) => timers.delete(entry),
  };
  const wait = (ms) => {
    for (const entry of [...timers]) {
      entry.ms -= ms;
      if (entry.ms > 0) continue;
      timers.delete(entry);
      entry.run();
    }
  };
  return { timers, timer, wait };
}

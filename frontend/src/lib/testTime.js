// Time in tests: neither helper depends on how busy the machine is.
import { test } from "node:test";

/**
 * How much CPU time `run` takes, in milliseconds, for tests that a function
 * reads its input once. Wall time also counts waiting for a busy machine,
 * which made these tests fail with nothing wrong.
 */
export function cpuMs(run) {
  const start = process.cpuUsage();
  run();
  const { user, system } = process.cpuUsage(start);
  return (user + system) / 1000;
}

/**
 * A test on mock time, which moves on 5 ms whenever its promises have
 * settled, so code that waits seconds costs no real time.
 */
export function timed(name, run) {
  test(name, async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: 1_000_000 });
    let done = false;
    const running = run().finally(() => (done = true));
    running.catch(() => {});
    while (!done) {
      await new Promise((resolve) => setImmediate(resolve));
      t.mock.timers.tick(5);
    }
    await running;
  });
}

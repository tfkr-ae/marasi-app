// Node test reporter that fails CI if any single top-level JS test takes
// longer than MAX_MS. Catches accidental real sleeps or runaway loops before
// they merge; run via --test-reporter alongside the default spec reporter.

const MAX_MS = Number(process.env.JS_TEST_MAX_MS || 1500);

export default async function* (source) {
  const slow = [];
  for await (const event of source) {
    if (event.type !== "test:pass" && event.type !== "test:fail") continue;
    if (event.data.nesting !== 0) continue;
    const ms = event.data.details?.duration_ms ?? 0;
    if (ms > MAX_MS) {
      slow.push({
        ms: Math.round(ms),
        file: event.data.file || "",
        name: event.data.name || "",
      });
    }
  }
  if (slow.length > 0) {
    slow.sort((a, b) => b.ms - a.ms);
    yield `\nSlow JS test budget exceeded (> ${MAX_MS} ms):\n`;
    for (const item of slow) {
      yield `  ${item.ms} ms  ${item.file} :: ${item.name}\n`;
    }
    yield "Use mock timers (`timed`) or stub fast fixtures instead of real waits.\n";
    process.exitCode = 1;
  }
}

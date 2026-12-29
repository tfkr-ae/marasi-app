// The end-to-end checks of extension interfaces (scripts/check-interfaces.sh):
// the app's server build in headless Chrome, against a real Marasi service,
// with the packages in extensions/. Each file in cases/ exports
// `async (t, report)`, with `t` from app.js, and has an app of its own: a phone's,
// when the file exports `phone` ("ios" for an iPhone), and one whose frames
// have no WebRTC when it exports `webRTCOff`. `env` is added to the app's own.
//
//   MARASI_CLI=/path/to/marasi node frontend/interface-checks/run.js [case …]
import fs from "node:fs";
import os from "node:os";
import { createReport } from "../tool-checks/report.js";
import { startApp } from "./app.js";

const cli = process.env.MARASI_CLI;
if (!cli) throw new Error("Set MARASI_CLI to a Marasi binary, or run scripts/check-interfaces.sh");
const chosen = process.argv.slice(2);
const names = fs
  .readdirSync(new URL("./cases", import.meta.url))
  .map((file) => file.replace(/\.js$/, ""))
  .filter((name) => !chosen.length || chosen.includes(name));

// Interrupted, it still stops what it started.
const open = new Set();
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.once(signal, async () => {
    await Promise.all([...open].map((close) => close()));
    process.exit(1);
  });
}

// Each case starts a browser, a service and an app, so as many run at once as
// there are cores (INTERFACE_CASES sets another number). The long ones go first.
const LONG = ["background", "page", "shortcuts", "starter", "stores", "hostile", "clients", "project"];
const rank = (name) => (LONG.indexOf(name) + 1 || LONG.length + 1);
const queue = names.sort((a, b) => rank(a) - rank(b));
const codes = [];
async function runCase(name) {
  const report = createReport(`interfaces, ${name}`);
  const start = Date.now();
  await report.check("it ran to the end", async () => {
    const { default: check, phone, webRTCOff, env } = await import(`./cases/${name}.js`);
    const { t, close } = await startApp({ cli, phone, webRTCOff, env });
    open.add(close);
    try {
      await check(t, report);
    } finally {
      open.delete(close);
      await close();
    }
    return `${Math.round((Date.now() - start) / 1000)} s`;
  });
  return report.finish();
}
await Promise.all(
  Array.from({ length: Math.min(Number(process.env.INTERFACE_CASES) || os.availableParallelism(), queue.length) }, async () => {
    while (queue.length) codes.push(await runCase(queue.shift()));
  }),
);
process.exit(Math.max(0, ...codes));

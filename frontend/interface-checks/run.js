// The end-to-end checks of extension interfaces (scripts/check-interfaces.sh):
// the app's server build in headless Chrome, against a real Marasi service,
// with the packages in extensions/. Each file in cases/ exports
// `async (t, report)`, with `t` from app.js, and has an app of its own: a phone's,
// when the file exports `phone`, "ios" for an iPhone.
//
//   MARASI_CLI=/path/to/marasi node frontend/interface-checks/run.js [case …]
import fs from "node:fs";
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
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, async () => {
    await Promise.all([...open].map((close) => close()));
    process.exit(1);
  });
}

const codes = await Promise.all(
  names.map(async (name) => {
    const report = createReport(`interfaces, ${name}`);
    await report.check("it ran to the end", async () => {
      const { default: check, phone } = await import(`./cases/${name}.js`);
      const { t, close } = await startApp({ cli, phone });
      open.add(close);
      try {
        await check(t, report);
      } finally {
        open.delete(close);
        await close();
      }
    });
    return report.finish();
  }),
);
process.exit(Math.max(0, ...codes));

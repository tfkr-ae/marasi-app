// The starter (skills/marasi-rig-ui/references/starter/), as an author has it: a clean copy,
// installed from its lockfile, built to one HTML file, and pushed at each save.
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const STARTER = fileURLToPath(new URL("../../../skills/marasi-rig-ui/references/starter", import.meta.url));
const TITLE = "My Rig";
const run = promisify(execFile);
// npm is a script of its own on Windows.
const shell = process.platform === "win32";

export default async function (t, report) {
  const step = async (name, act) => {
    let failed = null;
    await report.check(name, () => act().catch((err) => Promise.reject((failed = err))));
    if (failed) throw new Error(`"${name}" failed`);
  };
  // Only the files an author gets: nothing installed or built here before.
  const { stdout } = await run("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: STARTER });
  const folder = t.folder("starter", Object.fromEntries(stdout.split("\0").filter(Boolean).map((file) => [file, fs.readFileSync(path.join(STARTER, file), "utf8")])));
  const npm = async (...args) => {
    try {
      return (await run("npm", args, { cwd: folder, shell })).stdout;
    } catch (err) {
      throw new Error(`npm ${args.join(" ")}: ${err.stdout}${err.stderr}`);
    }
  };
  const built = path.join(folder, "assets/web/index.html");
  const stops = [];
  /** Starts something that goes on until the end. `said()` is its output. */
  function start(command, args, options) {
    const child = spawn(command, args, { cwd: folder, detached: !shell, ...options });
    let said = "";
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => (said += chunk));
    const ended = new Promise((resolve) => child.on("close", resolve).on("error", resolve));
    stops.push(async () => {
      // With what it started itself.
      if (child.exitCode === null && child.signalCode === null) {
        if (shell) child.kill();
        else process.kill(-child.pid, "SIGTERM");
      }
      await ended;
    });
    return () => said;
  }

  const server = http.createServer((req, res) => res.writeHead(404).end());
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const capture = (at) =>
    new Promise((resolve, reject) => {
      http.get({ host: "127.0.0.1", port: t.proxyPort, path: `${origin}${at}`, headers: { Host: new URL(origin).host } }, (res) => res.resume().on("end", resolve)).on("error", reject);
    });
  const cells = () => t.inside(TITLE, `[...document.querySelectorAll(".requests tbody tr")].map((row) => [row.querySelector(".open").textContent, row.cells[2].textContent, row.cells[2].className])`);

  try {
    await step("it installs from its lockfile, and its code fits the types", async () => {
      await npm("ci", "--no-audit", "--no-fund", "--prefer-offline");
      await npm("run", "check");
    });
    await step("it builds one HTML file, with nothing left to load", async () => {
      await npm("run", "build");
      assert.deepEqual(fs.readdirSync(path.dirname(built)), ["index.html"]);
      assert.doesNotMatch(fs.readFileSync(built, "utf8"), /<(script|link|img)[^>]*\s(src|href)=/);
    });
    await step("push --watch puts it in the project, and it shows the traffic", async () => {
      await capture("/first");
      const said = start(process.env.MARASI_CLI, ["--config-dir", t.cliConfig, "rig", "push", "--watch"]);
      await t.until("the push", () => /enabled/.test(said()));
      await t.click("[data-testid=interface-tile]", "My Rig");
      await t.click("[data-testid=approve-interface] button", "Approve and open");
      await t.until("the request", async () => (await cells())?.length === 1);
      assert.match((await cells())[0].join(" "), /^\/first 404 m-num m-status-4xx/);
      await t.until("its route's answer", async () => (await t.inside(TITLE, `document.querySelector("[aria-label=Hosts] tbody").textContent.trim()`)) === `${new URL(origin).host}1`);
      await capture("/second");
      await t.until("the next one", async () => (await cells())?.map(([at]) => at).join() === "/second,/first");
    });
    await step("a save is built, pushed and shown, and its filter is kept", async () => {
      await t.inside(TITLE, `(() => { const field = document.querySelector("input"); field.value = 'path = "/first"'; field.dispatchEvent(new Event("input", { bubbles: true })); })()`);
      await t.until("the filter", async () => (await cells())?.map(([at]) => at).join() === "/first");
      const watch = start("npm", ["run", "dev"], { shell });
      await t.until("the first build", () => /built in/.test(watch()));
      const app = path.join(folder, "src/App.svelte");
      fs.writeFileSync(app, fs.readFileSync(app, "utf8").replace("<h1>My Rig</h1>", "<h1>Saved</h1>"));
      await t.until("the new version", async () => {
        // The device may ask again for other HTML.
        await t.page.evaluate(`[...document.querySelectorAll("[data-testid=approve-interface] button")].find((e) => e.textContent.includes("Approve and open"))?.click()`);
        return (await t.inside(TITLE, `document.querySelector("h1")?.textContent`)) === "Saved";
      });
      await t.until("the kept filter", async () => (await cells())?.map(([at]) => at).join() === "/first");
    });
    await step("a long path and host fit a phone's width, and the whole of a path's cell opens it", async () => {
      await capture(`/${"long-".repeat(60)}`);
      await t.inside(TITLE, `(() => { const field = document.querySelector("input"); field.value = ""; field.dispatchEvent(new Event("input", { bubbles: true })); })()`);
      await t.until("the long one", async () => (await cells())?.some(([at]) => at.startsWith("/long-")));
      const { width, height } = await t.page.evaluate("({ width: innerWidth, height: innerHeight })");
      for (const now of [390, width]) {
        await t.page.call("Emulation.setDeviceMetricsOverride", { width: now, height, deviceScaleFactor: 1, mobile: false });
        await t.wait(300);
        const [over, gap, column] = await t.inside(TITLE, `(() => {
          const body = document.querySelector(".requests .m-pane-body");
          document.querySelector(".requests .host").textContent = "a-very-long-host-name.".repeat(8);
          const [cell, button] = [document.querySelector("td.open"), document.querySelector("td.open button")].map((e) => e.getBoundingClientRect());
          return [body.scrollWidth - body.clientWidth, cell.width - button.width + cell.height - button.height, cell.width];
        })()`);
        assert.equal(over, 0, `at ${now} px`);
        // The row's line, under the button.
        assert.ok(gap <= 2, `${gap} px of the cell are beside the button`);
        assert.ok(column > 60, `the path has ${column} px`);
      }
      await t.page.call("Emulation.clearDeviceMetricsOverride");
      await t.page.call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
    });
    await step("with nothing to show, it says so", async () => {
      const filter = (text) => t.inside(TITLE, `(() => { const field = document.querySelector("input"); field.value = ${JSON.stringify(text)}; field.dispatchEvent(new Event("input", { bubbles: true })); })()`);
      await filter('path = "/none"');
      await t.until("the empty state", () => t.inside(TITLE, `document.querySelector(".requests").textContent.includes("No requests")`));
      await filter('path = "/first"');
      await t.until("the request again", async () => (await cells())?.length === 1);
    });
    await step("a request opens in the Ledger", async () => {
      await t.clickInside(TITLE, ".open button");
      await t.page.waitFor(`location.pathname === "/ledger"`, { message: "it isn't the Ledger" });
    });
  } finally {
    for (const stop of stops.reverse()) await stop();
    server.closeAllConnections();
    server.close();
  }
}

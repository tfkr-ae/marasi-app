// An interface that starts with the project.
import assert from "node:assert/strict";
import fs from "node:fs";

const TITLE = "Watcher";
const PACKAGE = "tfkr/watcher";
const PROMPT = "[data-testid=approve-extension]";
const PAGE = "[data-testid=interface-page]";

export default async function (t, report) {
  const { page } = t;
  const step = async (name, run) => {
    let failed = null;
    await report.check(name, () => run().catch((err) => Promise.reject((failed = err))));
    if (failed) throw new Error(`"${name}" failed`);
  };
  const folder = (version, more = "") =>
    t.folder("watcher", {
      "manifest.json": JSON.stringify({ id: PACKAGE, name: TITLE, version, permissions: [], min_api_level: 1, clients: { "marasi-app": { ui: "assets/index.html", sdk: 1, background: true } } }),
      "assets/index.html": `<title>${TITLE}</title><p>on</p>${more}`,
    });
  const config = () => fs.readFileSync(t.config, "utf8");
  const runs = () => t.until("it to run", async () => (await t.inside(TITLE, "document.querySelector('p').textContent")) === "on");
  const hidden = () => page.evaluate(`[...document.querySelectorAll("${PAGE}")].every((e) => !e.getClientRects().length)`);
  const mounted = () => page.evaluate(`document.querySelectorAll("${PAGE}").length`);
  const loadAgain = async () => {
    await page.evaluate("(window.before = true)");
    await page.call("Page.reload");
    await page.waitFor(`!window.before && document.querySelector("[data-testid=interface-tile]")`);
  };
  const overview = async () => {
    await t.click(".nav-rail a", "Extensions");
    await t.shows("[data-testid=extension-overview]");
  };

  t.onStuck(async () => `the config says ${JSON.stringify(config().match(/interfaces_not_started:[^]*?(?=\n\S|$)/g))}, and the page ${await page.evaluate(`JSON.stringify({ at: location.pathname, visible: document.visibilityState, frames: document.querySelectorAll("[data-testid=interface-frame]").length })`)}`);

  await step("the extension's prompt says that it covers an interface that starts with the project", async () => {
    await t.marasi("extension", "push", folder("1.0.0"), "--json");
    await t.click(".nav-rail a", "Extensions");
    await t.click("[data-testid=extension-strip] button", "Review");
    await t.shows(PROMPT, "Approved on this device too");
    await t.shows(PROMPT, "Starts with the project");
    await t.click(`${PROMPT} button`, "Approve and start");
  });
  await step("it starts hidden", async () => {
    await runs();
    assert.equal(await hidden(), true);
  });
  await step("it starts again with the project", async () => {
    await loadAgain();
    await runs();
    assert.equal(await hidden(), true);
  });
  await step("turned off on this device, it doesn't start, and runs when it is opened", async () => {
    await overview();
    await t.click("[data-testid=extension-overview] label", "Start with the project");
    await t.until("the switch to be saved", () => /interfaces_not_started:\s*\n\s*- tfkr\/watcher/.test(config()));
    await loadAgain();
    await t.wait(1000);
    assert.equal(await mounted(), 0);
    await t.click("[data-testid=interface-tile]", TITLE);
    await runs();
  });
  await step("turned on, it starts", async () => {
    await loadAgain();
    await overview();
    await t.click("[data-testid=extension-overview] label", "Start with the project");
    await runs();
    assert.equal(await hidden(), true);
  });
  await step("one that hangs out of sight is stopped, and doesn't start with the project any more", async () => {
    // Longer than the app waits. One without an end would hold up the checks too.
    await t.inside(TITLE, "(setTimeout(() => { for (const end = Date.now() + 40000; Date.now() < end; ); }, 100), 1)");
    await t.shows("[data-testid=toast]", `${TITLE} stopped responding. It no longer starts with the project`);
    await t.until("the switch to be saved", () => /interfaces_not_started:\s*\n\s*- tfkr\/watcher/.test(config()));
    assert.equal(await page.evaluate("document.querySelectorAll('[data-testid=interface-frame]').length"), 0);
    await loadAgain();
    await t.wait(1000);
    assert.equal(await mounted(), 0);
    await t.click("[data-testid=interface-tile]", TITLE);
    await runs();
    await overview();
    await t.click("[data-testid=extension-overview] label", "Start with the project");
  });
  await step("one this device hasn't approved asks nothing and runs nothing until it is visited", async () => {
    await t.install(folder("2.0.0", "<p>new</p>"), {}, { device: false });
    await t.until("the new version to wait", async () => (await mounted()) === 1 && !(await page.evaluate("document.querySelectorAll('[data-testid=interface-frame]').length")));
    assert.equal(await hidden(), true);
    await t.click("[data-testid=interface-tile]", TITLE);
    await t.click("[data-testid=approve-interface] button", "Approve and open");
    await runs();
  });
}

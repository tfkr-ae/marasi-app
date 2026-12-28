// An interface that starts with the project, and what keeps one that hangs
// from freezing the app at every launch. Chrome gives a sandboxed frame a
// process of its own, so the loop here is in the app's own page, which is
// what an interface's loop comes to where the two share a thread.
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
  const unproven = () => /interfaces_unproven:\s*\n\s*- tfkr\/watcher/.test(config());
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

  t.onStuck(async () => `the config says ${JSON.stringify(config().match(/interfaces_(?:unproven|not_started):[^]*?(?=\n\S|$)/g))}, and the page ${await page.evaluate(`JSON.stringify({ at: location.pathname, visible: document.visibilityState, frames: document.querySelectorAll("[data-testid=interface-frame]").length })`)}`);

  await step("the extension's prompt says that it covers an interface that starts with the project", async () => {
    await t.marasi("extension", "push", folder("1.0.0"), "--json");
    await t.click(".nav-rail a", "Extensions");
    await t.click("[data-testid=extension-strip] button", "Review");
    await t.shows(PROMPT, "Approved on this device too");
    await t.shows(PROMPT, "Starts with the project");
    await t.click(`${PROMPT} button`, "Approve and start");
  });
  await step("it starts hidden, under guard, until the page has answered beside it", async () => {
    await runs();
    assert.equal(await hidden(), true);
    assert.equal(unproven(), true);
    await t.until("it to be proven", () => !unproven());
  });
  await step("it starts again with the project", async () => {
    await loadAgain();
    await runs();
    assert.equal(await hidden(), true);
    await t.until("it to be proven", () => !unproven());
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
    await t.until("it to be proven", () => !unproven());
    await loadAgain();
    await overview();
    await t.click("[data-testid=extension-overview] label", "Start with the project");
    await runs();
    assert.equal(await hidden(), true);
    await t.until("it to be proven", () => !unproven());
  });
  await step("after the app was killed while its page was frozen, it isn't started, and the Extensions page says so", async () => {
    // Longer than the app waits before it takes the page for frozen.
    await page.evaluate("(() => { const end = Date.now() + 8000; setTimeout(() => { while (Date.now() < end); }); })()");
    await t.until("the freeze to be noticed", () => unproven());
    await t.restart();
    await loadAgain();
    await overview();
    await t.shows("[data-testid=extension-strip]", "Interface not started: Marasi App stopped while it ran");
    assert.equal(await mounted(), 0);
  });
  await step("Start starts it, and it starts with the project again", async () => {
    await t.click("[data-testid=extension-strip] button", "Start");
    await runs();
    await t.gone("[data-testid=extension-strip]");
    await t.until("it to be proven", () => !unproven());
    await loadAgain();
    await runs();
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

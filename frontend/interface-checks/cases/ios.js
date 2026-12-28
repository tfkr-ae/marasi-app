// Interfaces on an iPhone: off until Settings turns them on, and stopped as
// soon as it turns them off. Chrome stands in for the iPhone.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

export const phone = "ios";

const TITLE = "Notes";
const PROMPT = "[data-testid=approve-extension]";
const ASK = "[data-testid=approve-interface]";
const STRIP = "[data-testid=extension-strip]";
// Where to put pictures, for a person to look at.
const SHOTS = process.env.INTERFACE_SHOTS;

export default async function (t, report) {
  const { page } = t;
  const step = async (name, run) => {
    let failed = null;
    await report.check(name, () => run().catch((err) => Promise.reject((failed = err))));
    if (failed) throw new Error(`"${name}" failed`);
  };
  async function shoot(name) {
    if (!SHOTS) return;
    for (const mode of ["light", "dark"]) {
      await page.evaluate(`document.documentElement.classList.toggle("dark", ${mode === "dark"})`);
      await t.wait(400);
      const { data } = await page.call("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: 390, height: 844, scale: 2 } });
      fs.writeFileSync(path.join(SHOTS, `${name}-${mode}.png`), Buffer.from(data, "base64"));
    }
    await page.evaluate(`document.documentElement.classList.remove("dark")`);
  }
  const folder = t.folder("notes", {
    "manifest.json": JSON.stringify({ id: "tfkr/notes", name: TITLE, version: "1.0.0", permissions: ["traffic:read"], min_api_level: 1, clients: { "marasi-app": { ui: "assets/index.html", sdk: 1, background: true } } }),
    "assets/index.html": `<title>${TITLE}</title><p>on</p>`,
    "routes.lua": `return { hi = { handler = function() return { hi = 1 } end } }`,
  });
  const config = () => fs.readFileSync(t.config, "utf8");
  const count = (selector) => page.evaluate(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
  const text = () => t.inside(TITLE, "document.querySelector('p').textContent");
  // What More lists beside the app's own pages.
  const tiles = async () => {
    await t.click(".bottom-bar-more");
    await t.shows(".bottom-bar-sheet button", "Settings");
    const found = await page.evaluate(`[...document.querySelectorAll(".bottom-bar-sheet button")].filter((e) => e.textContent.trim() === "${TITLE}").length`);
    await t.click(".bottom-bar-more");
    await t.gone(".bottom-bar-sheet");
    return found;
  };
  const openPage = async (name) => {
    const inBar = `.bottom-bar button[aria-label="${name}"]`;
    if (await count(inBar)) return t.click(inBar);
    await t.click(".bottom-bar-more");
    await t.click(".bottom-bar-sheet button", name);
  };
  const loadAgain = async () => {
    await page.evaluate("(window.before = true)");
    await page.goto(t.url);
    await page.waitFor(`!window.before && document.querySelector(".bottom-bar")`);
  };
  let id;

  await step("the prompt covers only the Lua, which runs, and nothing of the interface shows", async () => {
    ({ id } = JSON.parse(await t.marasi("extension", "push", folder, "--json")));
    await openPage("Extensions");
    await t.click(`${STRIP} button`, "Review");
    await t.shows(PROMPT, "Read stored requests and responses");
    const said = await page.evaluate(`document.querySelector("${PROMPT}").textContent`);
    assert.doesNotMatch(said, /interface|Starts with the project/i);
    await shoot("ios-prompt-off");
    await t.click(`${PROMPT} button`, "Approve");
    await t.until("its Lua to run", async () => /"hi": ?1/.test(await t.marasi("extension", "call", id, "hi").catch(() => "")));
    await t.gone(PROMPT);
    assert.deepEqual([await count("[data-testid=open-interface]"), await count("[data-testid=interface-page]"), await tiles()], [0, 0, 0]);
    assert.doesNotMatch(config(), /interface_approvals/);
  });
  await step("the Extensions page says that interfaces are off, and leads to the setting", async () => {
    await t.shows(STRIP, "Interfaces are off");
    // On a phone, the Overview's switch is in the Settings tab.
    await t.click("[role=tab]", "Settings");
    assert.equal(await count("[aria-label='Start with the project']"), 0);
    await t.click("[role=tab]", "Overview");
    await shoot("ios-extensions-off");
    await t.click(`${STRIP} button`, "Open Settings");
    await t.shows(".settings-section", "Extension interfaces");
    assert.equal(await page.evaluate(`document.querySelector("[aria-label='Extension interfaces']").getAttribute("aria-checked")`), "false");
    await shoot("ios-setting-off");
  });
  await step("turned on, it has its tile, and asks at its first Open", async () => {
    await t.click("[aria-label='Extension interfaces'] label");
    await t.until("the setting to be saved", () => /ios_extension_interfaces: "?true/.test(config()));
    await shoot("ios-setting-on");
    assert.equal(await tiles(), 1);
    await openPage("Extensions");
    await t.gone(STRIP);
    await t.click("[role=tab]", "Settings");
    await t.shows("[aria-label='Start with the project']");
    await t.click("[data-testid=open-interface]");
    await t.shows(ASK, "Approve Notes's interface?");
    await t.shows(ASK, "Starts with the project");
    assert.equal(await count("[data-testid=interface-frame]"), 0);
    await shoot("ios-asks");
    await t.click(`${ASK} button`, "Approve and open");
    await t.until("it to run", async () => (await text()) === "on");
  });
  await step("turned on, it starts with the project", async () => {
    await loadAgain();
    await t.until("it to start, hidden", async () => (await text()) === "on");
    assert.equal(await page.evaluate("location.pathname"), "/");
  });
  await step("turned off, it stops at once and stays off when the app loads again", async () => {
    await openPage("Settings");
    await t.click(".settings-nav button", "Extension interfaces");
    await t.shows("[aria-label='Extension interfaces']");
    assert.equal(await text(), "on");
    await t.click("[aria-label='Extension interfaces'] label");
    await t.until("it to stop", async () => (await count("[data-testid=interface-page]")) === 0 && (await text()) === null);
    assert.equal(await tiles(), 0);
    await loadAgain();
    await openPage("Extensions");
    await t.shows(STRIP, "Interfaces are off");
    await t.wait(1000);
    assert.deepEqual([await count("[data-testid=interface-page]"), await tiles()], [0, 0]);
  });
}

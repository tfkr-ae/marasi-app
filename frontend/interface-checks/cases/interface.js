// The example extension in the app: opening it, what it can do, and what ends it.
import assert from "node:assert/strict";

const TITLE = "Interface Example";
const MOD = process.platform === "darwin" ? "meta" : "ctrl";
const R = { key: "r", code: "KeyR", keyCode: 82 };

export default async function (t, report) {
  const { page } = t;
  // Each step starts where the last one ended, so the first failure ends the case.
  const step = async (name, run) => {
    let failed = null;
    await report.check(name, () => run().catch((err) => Promise.reject((failed = err))));
    if (failed) throw new Error(`"${name}" failed`);
  };
  const id = await t.install(t.folder("example"));
  const ready = () => t.until("the example", () => t.inside(TITLE, "'ready' in document.querySelector('#own').dataset"));
  const status = () => t.inside(TITLE, "document.querySelector('#own [role=status]').textContent");
  const notes = () => t.inside(TITLE, "[...document.querySelectorAll('#own li')].map((e) => e.textContent).sort().join()");
  const press = (what) => t.inside(TITLE, `document.querySelector("#own [data-do=${what}]").click()`);
  const add = (text) => t.inside(TITLE, `(document.querySelector("#own input").value = ${JSON.stringify(text)}, document.querySelector("#own [data-do=add]").click())`);

  await step("it doesn't start before it is visited", async () => {
    await t.shows("[data-testid=interface-tile]", "Example");
    assert.equal(await t.inside(TITLE, "1"), null);
  });
  await step("its rail tile opens it, and it calls its own route", async () => {
    await t.click("[data-testid=interface-tile]", "Example");
    await ready();
    await add("one");
    await t.until("the note", async () => (await status()) === "Added one" && (await notes()) === "one");
  });
  await step("a refused call gives the extension's own code", async () => {
    await press("refuse");
    await t.until("the refusal", async () => (await status()) === "no_reason: This always refuses");
  });
  await step("it keeps its place while another page shows", async () => {
    await t.inside(TITLE, "(window.kept = 'here')");
    await t.click(".nav-rail a", "Ledger");
    await t.gone("[data-testid=interface-page]");
    await add("two");
    await t.until("the hidden page", async () => (await notes()) === "one,two");
    await page.press({ key: "1", code: "Digit1", keyCode: 49 }, [MOD, "alt"]);
    await t.shows("[data-testid=interface-page]");
    assert.equal(await t.inside(TITLE, "window.kept"), "here");
  });
  await step("⌘K has Reload and Manage, and Reload starts it afresh", async () => {
    await page.press({ key: "k", code: "KeyK", keyCode: 75 }, [MOD]);
    await t.shows("dialog[open]", "Manage Extension");
    await t.click("dialog[open] button", "Reload Interface");
    await t.until("a fresh one", async () => (await t.inside(TITLE, "window.kept === undefined")) === true);
    await ready();
    assert.equal(await notes(), "one,two");
  });
  await step("its errors and log are in the Logs tab, marked Interface", async () => {
    await press("throw");
    await page.press({ key: "e", code: "KeyE", keyCode: 69 }, [MOD]);
    await t.shows("[data-testid=extension-header]", TITLE);
    await t.click("[role=tab]", "Logs");
    for (const text of ["Thrown by the example", "The example is ready"]) await t.shows("[data-testid=extension-logs] > div", text);
    const line = await page.evaluate(`[...document.querySelectorAll("[data-testid=extension-logs] > div")].find((e) => e.textContent.includes("Thrown")).innerText`);
    assert.match(line, /^ERROR[\s\S]*· Interface/);
  });
  await step("Open is beside the switch", async () => {
    await t.click("[data-testid=open-interface]");
    await t.shows("[data-testid=interface-page]");
  });
  await step("a page load never starts on it", async () => {
    await page.evaluate("(window.before = true)");
    await page.call("Page.reload");
    await page.waitFor(`!window.before && document.querySelector("[data-testid=interface-tile]")`);
    assert.equal(await page.evaluate("location.pathname"), "/");
    assert.equal(await t.inside(TITLE, "1"), null);
  });
  await step("a new version takes its place", async () => {
    await t.click("[data-testid=interface-tile]", "Example");
    await ready();
    await t.inside(TITLE, "(window.kept = 'old')");
    const folder = t.folder("example");
    const fs = await import("node:fs");
    const manifest = JSON.parse(fs.readFileSync(`${folder}/manifest.json`, "utf8"));
    fs.writeFileSync(`${folder}/manifest.json`, JSON.stringify({ ...manifest, version: "1.0.1" }));
    await t.install(folder);
    await t.until("the new version", async () => (await t.inside(TITLE, "window.kept === undefined")) === true);
    await ready();
  });
  await step("turning it off ends it, and it stays off until it is visited again", async () => {
    await t.marasi("extension", "disable", id);
    await t.shows("[data-testid=interface-missing]", "Off");
    assert.equal(await t.inside(TITLE, "1"), null);
    await t.click(".nav-rail a", "Ledger");
    // Turned on while its page still shows, it would rightly run.
    await t.gone("[data-testid=interface-missing]");
    await t.marasi("extension", "enable", id);
    await t.shows("[data-testid=interface-tile]", "Example");
    // As long as it would have taken to come back.
    await t.wait(1000);
    assert.equal(await t.inside(TITLE, "1"), null);
  });

  const page0 = (html) => ({ "manifest.json": JSON.stringify({ id: "tfkr/leaver", name: "Leaver, whose name is far too long for a tile", version: "1.0.0", permissions: [], min_api_level: 1, clients: { "marasi-app": { ui: "assets/index.html", sdk: 1 } } }), "assets/index.html": html });
  await step("one that goes away before it has loaded is stopped too", async () => {
    await t.install(t.folder("leaver", page0(`<title>Leaver</title><script>location.href = "about:blank"</script>`)));
    await t.click("[data-testid=interface-tile]", "Leaver");
    await t.shows("[data-testid=interface-stopped]", "Interface stopped");
  });
  await step("a long name keeps to its tile", async () => {
    const [tile, rail] = await page.evaluate(`["[data-testid=interface-tile]", "[data-rail-page=ledger]"].map((s) => document.querySelector(s).getBoundingClientRect().width)`);
    assert.equal(tile, rail);
    assert.ok(rail < 80, `${rail}px`);
  });
  await step("pictures and fonts in the file itself work", async () => {
    const dot = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
    await t.install(t.folder("leaver", page0(`<title>Leaver</title><img src="${dot}" onload="window.drawn = true"><style>b { color: rgb(1, 2, 3) }</style><b>x</b>`)));
    await t.until("the picture", () => t.inside("Leaver", "window.drawn === true && getComputedStyle(document.querySelector('b')).color === 'rgb(1, 2, 3)'"));
  });

  const bad = { id: "tfkr/bad", name: "Bad", version: "1.0.0", permissions: [], min_api_level: 1, clients: { "marasi-app": { ui: "assets/index.html", sdk: 9 } } };
  await step("one this app can't open says so on the Extensions page, and its Lua runs", async () => {
    const badId = await t.install(t.folder("bad", { "manifest.json": JSON.stringify(bad), "assets/index.html": "x", "routes.lua": "return { hi = { handler = function() return { hi = 1 } end } }" }));
    await t.click(".nav-rail a", "Extensions");
    await t.click("[data-testid=extension-row]", "Bad");
    await t.shows("[data-testid=extension-strip]", "Needs a newer Marasi App");
    assert.equal(await page.evaluate(`Boolean(document.querySelector("[data-testid=open-interface]"))`), false);
    assert.match(await t.marasi("extension", "call", badId, "hi"), /"hi": ?1/);
  });
  await step("changing project ends it", async () => {
    await t.click("[data-testid=interface-tile]", "Leaver");
    await t.until("it", () => t.inside("Leaver", "1"));
    await t.marasi("project", "open", "--name", "other");
    await page.waitFor(`!document.querySelector("[data-testid=interface-tile]")`);
    assert.equal(await t.inside("Leaver", "1"), null);
  });
  await step("the connection banner goes above it, and it ends where the window does", async () => {
    await t.install(t.folder("under", page0("<title>Leaver</title>x")));
    await t.click("[data-testid=interface-tile]", "Leaver");
    await t.until("it", () => t.inside("Leaver", "1"));
    await t.marasi("service", "stop");
    await t.shows("[data-testid=connection-banner]");
    const [banner, frame, height] = await page.evaluate(`[...["[data-testid=connection-banner]", "[data-testid=interface-frame]"].map((s) => { const { top, bottom } = document.querySelector(s).getBoundingClientRect(); return { top, bottom }; }), innerHeight]`);
    assert.equal(frame.top, banner.bottom);
    assert.equal(frame.bottom, height);
  });
}

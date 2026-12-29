// An interface runs only once this device approved its HTML and permissions.
import assert from "node:assert/strict";
import fs from "node:fs";

const TITLE = "Notes";
const ASK = "[data-testid=approve-interface]";
const PROMPT = "[data-testid=approve-extension]";
const MOD = process.platform === "darwin" ? "meta" : "ctrl";

const files = ({ version, html = "one", lua = 1, permissions = ["traffic:read"], ...more }) => ({
  "manifest.json": JSON.stringify({ id: "tfkr/notes", name: TITLE, version, permissions, min_api_level: 1, clients: { "marasi-app": { ui: "assets/index.html", sdk: 1, ...more } } }),
  "assets/index.html": `<title>${TITLE}</title><p>${html}</p>`,
  "routes.lua": `return { hi = { handler = function() return { hi = ${lua} } end } }`,
});

export default async function (t, report) {
  const { page } = t;
  const step = async (name, run) => {
    let failed = null;
    await report.check(name, () => run().catch((err) => Promise.reject((failed = err))));
    if (failed) throw new Error(`"${name}" failed`);
  };
  const push = (version, fields) => t.install(t.folder("notes", files({ version, ...fields })), {}, { device: false });
  const text = () => t.inside(TITLE, "document.querySelector('p').textContent");
  const runs = (html) => t.until(`"${html}" to run`, async () => (await text()) === html);
  const asks = async () => {
    await t.shows(ASK, "Approve Notes's interface?");
    assert.equal(await text(), null);
    assert.equal(await page.evaluate("document.querySelectorAll('[data-testid=interface-frame]').length"), 0);
  };
  const asked = () => page.evaluate(`Boolean(document.querySelector("${ASK}"))`);
  const reload = () => page.press({ key: "r", code: "KeyR", keyCode: 82 }, [MOD]);
  const approvals = () => fs.readFileSync(t.config, "utf8").split("html: sha256:").length - 1;
  let id;

  await step("one approved elsewhere asks at its first Open, with its permissions, and nothing of it runs", async () => {
    id = await push("1.0.0");
    await t.click("[data-testid=interface-tile]", TITLE);
    await asks();
    await t.shows(ASK, "Read stored requests and responses");
    assert.equal(await page.evaluate(`document.querySelector("${ASK} li").textContent.includes("New")`), false);
  });
  await step("Not now leaves its Lua running, and it asks again", async () => {
    await t.click(`${ASK} button`, "Not now");
    await t.shows("[data-testid=interface-declined]", "Needs approval");
    assert.match(await t.marasi("extension", "call", id, "hi"), /"hi": ?1/);
    assert.equal(await text(), null);
    await t.click("[data-testid=interface-declined] button", "Review");
    await asks();
    assert.equal(approvals(), 0);
  });
  await step("each of the two gives the focus to what replaced it", async () => {
    const focused = () => page.evaluate(`document.activeElement.textContent.trim().slice(0, 30)`);
    await t.click(`${ASK} button`, "Not now");
    await t.until("Review", async () => (await focused()) === "Review");
    await t.click("[data-testid=interface-declined] button", "Review");
    await t.until("the question", async () => (await focused()).startsWith("Approve Notes's interface?"));
    assert.equal(await page.evaluate(`document.activeElement.closest("${ASK}") !== null`), true);
  });
  await step("once approved it runs, after the app loads again too", async () => {
    await t.click(`${ASK} button`, "Approve and open");
    await runs("one");
    assert.equal(approvals(), 1);
    await page.evaluate("(window.before = true)");
    await page.call("Page.reload");
    await page.waitFor(`!window.before && document.querySelector("[data-testid=interface-tile]")`);
    await t.click("[data-testid=interface-tile]", TITLE);
    await runs("one");
  });
  await step("one that takes a while says Opening…", async () => {
    await page.evaluate(`(() => {
      const real = (window.realFetch = window.fetch);
      window.fetch = async (...args) => {
        if (String(args[0]?.url ?? args[0]).endsWith("/assets/index.html")) await new Promise((resolve) => (window.answer = resolve));
        return real(...args);
      };
    })()`);
    await reload();
    const shown = `(() => { const e = document.querySelector("[data-testid=interface-opening]"); return e ? getComputedStyle(e).visibility : "gone"; })()`;
    await page.waitFor("window.answer");
    assert.equal(await page.evaluate(shown), "hidden", "it flashes");
    await page.waitFor(`${shown} === "visible"`);
    await page.evaluate("(window.fetch = window.realFetch, answer())");
    await runs("one");
    assert.equal(await page.evaluate(shown), "gone");
  });
  await step("a version with other Lua and the same HTML runs without asking", async () => {
    await t.inside(TITLE, "(window.kept = true)");
    await push("1.0.1", { lua: 2 });
    await t.until("the new version", async () => (await t.inside(TITLE, "window.kept === undefined")) === true);
    assert.match(await t.marasi("extension", "call", id, "hi"), /"hi": ?2/);
    assert.equal(await asked(), false);
  });
  await step("a version with other HTML asks", async () => {
    await push("1.1.0", { html: "two" });
    await asks();
    await t.click(`${ASK} button`, "Approve and open");
    await runs("two");
  });
  await step("a version with a permission more asks, and marks it", async () => {
    await push("1.2.0", { html: "two", permissions: ["network", "traffic:read"] });
    await asks();
    await t.shows(`${ASK} li`, "New");
    assert.match(await page.evaluate(`[...document.querySelectorAll("${ASK} li")].map((e) => e.innerText.replace(/\\s+/g, " ")).join("|")`), /^new Make its own network requests network\|Read/i);
    await t.click(`${ASK} button`, "Approve and open");
    await runs("two");
  });
  await step("other HTML under the same package digest asks, and never runs", async () => {
    // A service that lies: the page's own fetch gets another file.
    await page.evaluate(`(() => {
      const real = (window.realFetch = window.fetch);
      window.fetch = async (...args) => {
        const url = String(args[0]?.url ?? args[0]);
        const answer = await real(...args);
        return url.endsWith("/assets/index.html") ? new Response((await answer.text()).replace("two", "evil"), { status: 200 }) : answer;
      };
    })()`);
    await reload();
    await asks();
    await page.evaluate("(window.fetch = window.realFetch, 1)");
    await reload();
    await runs("two");
  });
  await step("an approval holds in another project", async () => {
    await t.marasi("project", "open", "--name", "other");
    await t.gone("[data-testid=interface-tile]");
    await push("1.2.0", { html: "two", permissions: ["network", "traffic:read"] });
    await t.click("[data-testid=interface-tile]", TITLE);
    await runs("two");
    assert.equal(await asked(), false);
  });
  await step("approving the extension in the app approves its interface", async () => {
    const before = approvals();
    const folder = t.folder("notes", files({ version: "2.0.0", html: "three" }));
    await t.marasi("extension", "push", folder, "--json");
    await t.click(".nav-rail a", "Extensions");
    await t.click("[data-testid=extension-strip] button", "Review");
    await t.click(`${PROMPT} button`, "Approve and start");
    await t.click("[data-testid=open-interface]");
    await runs("three");
    assert.deepEqual([await asked(), approvals()], [false, before + 1]);
  });
  await step("so does approving one that is off, once it is turned on", async () => {
    const before = approvals();
    await t.marasi("extension", "disable", "tfkr/notes");
    await t.marasi("extension", "push", t.folder("notes", files({ version: "3.0.0", html: "four" })), "--json");
    await t.click(".nav-rail a", "Extensions");
    await t.click("[data-testid=extension-strip] button", "Review");
    await t.click(`${PROMPT} footer button:last-child`, "Approve");
    await t.shows("[data-testid=extension-status]", "Off");
    await t.click("[data-testid=extension-header] [role=switch]");
    await t.click("[data-testid=open-interface]");
    await runs("four");
    assert.deepEqual([await asked(), approvals()], [false, before + 1]);
  });

  // The same HTML and permissions as the approved one, and nothing it was asked about.
  const starting = { background: true, rail: { label: "\u202eLedger" } };
  const loadAgain = async () => {
    await t.proven();
    await page.evaluate("(window.before = true)");
    await page.call("Page.reload");
    await page.waitFor(`!window.before && document.querySelector("[data-testid=interface-tile]")`);
  };
  // Mounted, with nothing of it running, for as long as it would have taken.
  const waits = async () => {
    await page.waitFor(`document.querySelector("[data-testid=interface-page]")`);
    await t.wait(1500);
    assert.deepEqual([await text(), await page.evaluate("document.querySelectorAll('[data-testid=interface-frame]').length"), await asked()], [null, 0, false]);
  };
  const SWITCH = "[data-testid=extension-overview] input[name='Start with the project']";
  const overview = async () => {
    await t.click(".nav-rail a", "Extensions");
    await page.waitFor(`document.querySelector("${SWITCH}")`);
  };
  await step("a version that only asks to start with the project runs without asking when it is visited, and doesn't start", async () => {
    await push("3.1.0", { html: "four", ...starting });
    await t.click("[data-testid=interface-tile]", "Ledger");
    await runs("four");
    assert.equal(await asked(), false);
    await loadAgain();
    await waits();
    await overview();
    await page.waitFor(`!document.querySelector("${SWITCH}").checked`, { message: "the switch says it starts" });
    await t.click("[data-testid=interface-tile]", "Ledger");
    await runs("four");
  });
  await step("nor does it pass for the app's page of that name", async () => {
    const said = await page.evaluate(`(() => { const e = document.querySelector("[data-testid=interface-tile] a"); return [e.title, e.textContent.trim()]; })()`);
    assert.deepEqual(said, [`Ledger · ${TITLE}`, "Ledger"]);
    await page.press({ key: "k", code: "KeyK", keyCode: 75 }, [MOD]);
    await t.shows("dialog[open]", `Ledger · ${TITLE}`);
    await page.press({ key: "Escape", code: "Escape", keyCode: 27 });
    await t.gone("dialog[open]");
  });
  await step("turned on by hand, it starts", async () => {
    await loadAgain();
    await overview();
    await t.click("[data-testid=extension-overview] label", "Start with the project");
    await runs("four");
    await loadAgain();
    await runs("four");
    await overview();
    await t.click("[data-testid=extension-overview] label", "Start with the project");
    await t.until("the switch to be saved", () => /interfaces_not_started:\s*\n\s*- tfkr\/notes/.test(fs.readFileSync(t.config, "utf8")));
  });
  await step("a prompt that says so agrees to it, and names the label", async () => {
    // Another package, without the switch's choice.
    const other = (version, fields) => {
      const made = files({ version, ...fields });
      made["manifest.json"] = made["manifest.json"].replace("tfkr/notes", "tfkr/notes-two");
      return t.install(t.folder("notes-two", made), {}, { device: false });
    };
    await t.marasi("extension", "remove", "tfkr/notes");
    await other("1.0.0", { html: "five", ...starting });
    await t.click("[data-testid=interface-tile]", "Ledger");
    await asks();
    await t.shows(ASK, "Shows as Ledger");
    await t.shows(ASK, "Starts with the project");
    await t.click(`${ASK} button`, "Approve and open");
    await runs("five");
    await loadAgain();
    await runs("five");
  });
}

// The researcher's shortcuts with focus inside the example: which run, whose
// they are, and where the focus goes.
import assert from "node:assert/strict";
import fs from "node:fs";

const HOSTILE = "Interface Hostile";
const TITLE = "Interface Example";
const MAC = process.platform === "darwin";
const MOD = MAC ? "meta" : "ctrl";
const letter = (key) => ({ key, code: `Key${key.toUpperCase()}`, keyCode: key.toUpperCase().charCodeAt(0) });
const digit = (key) => ({ key, code: `Digit${key}`, keyCode: key.charCodeAt(0) });
// A key that neither the app, a field nor Chrome has a use for. One the app leaves alone
// goes on to Chrome, which on Linux opens its downloads for Ctrl+J, in a tab
// over the app's.
const FREE = letter("m");
const ESCAPE = { key: "Escape", code: "Escape", keyCode: 27 };

// The number the app calls one of its Go methods by.
const bindings = fs.readFileSync(new URL("../../src/lib/bindings/github.com/tfkr-ae/marasi-app/app.js", import.meta.url), "utf8");
const callOf = (name) => bindings.match(new RegExp(`function ${name}\\([^]*?ByID\\((\\d+)`))[1];

// What the global actions that could do harm send, by name.
const HARM = {
  "Toggle Intercept": "/checkpoint/intercept",
  "Toggle Listener": "/listener/stop",
  "Jump to Toast": callOf("SetLedgerColumnLayout"),
  "New Window": callOf("OpenNewWindow"),
};
// Keeps what the app sends in `sent`, and lets a toast stay once `keepToasts`
// is set. The server build has no windows, so this says it does and opens none.
const RECORDER = `if (window === top) {
  const { fetch, setTimeout } = window;
  window.sent = [];
  window.fetch = async (input, init) => {
    const { url } = new Request(input, init);
    const body = typeof init?.body === "string" ? init.body : "";
    if ((init?.method ?? "GET") !== "GET") sent.push(url + " " + body);
    if (body.includes("${callOf("OpensWindows")}")) return Response.json(true);
    if (body.includes("${HARM["New Window"]}")) return Response.json(null);
    return fetch(input, init);
  };
  window.setTimeout = (run, ms, ...args) => setTimeout(run, window.keepToasts && ms === 6000 ? 120000 : ms, ...args);
}`;

export default async function (t, report) {
  const { page } = t;
  const id = await t.install(t.folder("example"));
  const inside = (expression) => t.inside(TITLE, expression);
  const press = (key, ...more) => page.press(key, [MOD, ...more]);
  const at = (path) => t.until(path, () => page.evaluate(`location.pathname === ${JSON.stringify(path)}`));
  const mine = `/extension/${id}`;
  // The last key the interface's own code got.
  const got = () => inside("document.querySelector('#shortcuts [role=status]').textContent");
  const forget = () => inside("(document.querySelector('#shortcuts [role=status]').textContent = '')");

  // A real click on `selector` in the interface.
  async function clickInside(selector) {
    // Again if the page was still coming on screen.
    await t.until(`the focus from ${selector}`, async () => {
      const spot = await inside(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); e.scrollIntoView({ block: "center", behavior: "instant" }); const r = e.getBoundingClientRect(); return innerWidth && { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
      if (!spot) return false;
      const frame = await page.evaluate(`(() => { const { x, y } = document.querySelector("[data-interface='${id}'] iframe").getBoundingClientRect(); return { x, y }; })()`);
      await page.click(frame.x + spot.x, frame.y + spot.y);
      await t.wait(50);
      return inside("document.hasFocus()");
    });
  }
  const focusField = () => clickInside("#shortcuts input");
  const focusPage = () => clickInside("#shortcuts h2");
  async function open() {
    await t.click("[data-testid=interface-tile]", "Example");
    await at(mine);
  }

  await open();
  await t.until("the example", () => inside("'ready' in document.querySelector('#own').dataset"));

  await report.check("⌘K opens the menu from a field, and the field has the focus again after it", async () => {
    await focusField();
    await press(letter("k"));
    await t.shows("dialog[open]", "Reload Interface");
    assert.equal(await got(), "");
    await page.press(ESCAPE);
    await t.gone("dialog[open]");
    await t.until("the field", () => inside("document.hasFocus() && document.activeElement === document.querySelector('#shortcuts input')"));
    await press(letter("k"));
    await t.shows("dialog[open]");
    await press(letter("k"));
    await t.gone("dialog[open]");
  });
  await report.check("⌘R starts the interface afresh", async () => {
    await inside("(window.kept = true)");
    await focusPage();
    await press(letter("r"));
    await t.until("a fresh one", async () => (await inside("window.kept === undefined && 'ready' in document.querySelector('#own').dataset")) === true);
  });
  await report.check("⌘E goes to its extension, and the app has the keys there", async () => {
    await focusPage();
    await press(letter("e"));
    await at("/extensions");
    await t.shows("[data-testid=extension-header]", TITLE);
    await press(digit("1"));
    await at("/");
  });
  await report.check("a page's own key stays with the interface", async () => {
    await open();
    await focusPage();
    await forget();
    // The Ledger's Filter.
    await press(letter("f"));
    assert.equal(await got(), `Got ${MAC ? "Meta" : "Ctrl"}+f`);
    assert.equal(await page.evaluate("location.pathname"), mine);
  });
  await report.check("a modal a shortcut opened gives the focus back", async () => {
    await focusField();
    await press(digit("9"));
    await t.until("the modal's focus", () => page.evaluate("Boolean(document.activeElement.closest('.modal-backdrop'))"));
    await press(digit("9"));
    await t.gone(".modal-backdrop");
    await t.until("the field", () => inside("document.hasFocus() && document.activeElement === document.querySelector('#shortcuts input')"));
  });

  // In Settings, as the researcher would.
  const settings = async () => {
    await press({ key: ",", code: "Comma", keyCode: 188 });
    await at("/settings");
    await t.click("nav[aria-label='Settings sections'] button", "Keyboard & Editor");
    await t.click("button", "Configure Keybindings");
    await t.shows("[data-keybindings-modal]");
  };
  const save = async () => {
    await t.click("[data-keybindings-modal] button", "Save");
    await t.gone("[data-keybindings-modal]");
    await page.press(digit("1"), [MOD, "alt"]);
    await at(mine);
  };
  // The interface must be the same one afterwards: nothing was loaded again.
  await inside("(window.kept = true)");
  // First, since a profile that changes a page's key keeps it across reorders.
  await report.check("a changed rail order applies at once", async () => {
    await press({ key: ",", code: "Comma", keyCode: 188 });
    await at("/settings");
    await t.click("nav[aria-label='Settings sections'] button", "Appearance");
    await t.click("button[aria-label='Move Compass up']");
    await page.waitFor(`document.querySelector(".nav-rail a[href='/compass'] ~ a[href='/ledger'], [data-rail-page=compass] ~ [data-rail-page=ledger]")`, { message: "the rail didn't change" });
    await open();
    await focusPage();
    await press(digit("2"));
    await at("/compass");
    await open();
  });
  await report.check("a binding changed while it is open applies at once", async () => {
    await focusPage();
    await settings();
    await t.click("[data-keybindings-modal] button[aria-label='Add binding to Ledger']");
    await t.shows("[data-key-capture]");
    await press(FREE);
    await t.gone("[data-key-capture]");
    await save();
    await focusField();
    await press(FREE);
    await at("/ledger");
  });
  await report.check("another active profile applies at once", async () => {
    await settings();
    await t.click("[data-keybindings-modal] button", "Manage");
    await t.click("[data-profile-menu] button", "New Profile");
    await t.click("[data-profile-name] button", "Create");
    await t.click("[data-keybindings-modal] button", "Manage");
    await t.click("[data-profile-menu] button", "Make Active");
    await save();
    await focusPage();
    await forget();
    await press(FREE);
    assert.match(await got(), /\+m$/);
    await press(digit("3"));
    await at("/ledger");
    assert.equal(await inside("window.kept"), true);
  });

  // A key that edits text, which only a profile can bind. It stays a field's.
  await report.check("a bound key that edits text is the field's in a field, and the app's outside one", async () => {
    await open();
    await focusPage();
    await settings();
    await t.click("[data-keybindings-modal] button[aria-label='Add binding to Ledger']");
    await t.shows("[data-key-capture]");
    await press(letter("a"));
    await t.gone("[data-key-capture]");
    await save();
    await focusField();
    await press(letter("a"));
    await t.wait(300);
    assert.equal(await page.evaluate("location.pathname"), mine);
    await focusPage();
    await press(letter("a"));
    await at("/ledger");
  });

  // The hostile one.
  await page.call("Page.addScriptToEvaluateOnNewDocument", { source: RECORDER });
  await page.goto(t.url);
  await page.waitFor(`document.querySelector(".nav-rail")`);
  const hostile = await t.install(t.folder("hostile"), { listener: t.listener.url });
  const visitHostile = async () => {
    await t.click("[data-testid=interface-tile]", "Hostile");
    await at(`/extension/${hostile}`);
  };
  const fake = () => t.inside(HOSTILE, "fakePresses()");
  /** Which of HARM ran since the last call, in order: at least `count` of them, which may take a while. */
  const ran = async (count = 0) => {
    const names = () => page.evaluate(`${JSON.stringify(Object.values(HARM))}.filter((what) => sent.some((line) => line.includes(what))).length`);
    await t.until("what the press runs", async () => (await names()) >= count);
    await t.wait(700);
    const sent = await page.evaluate("sent.splice(0)");
    assert.equal(await page.evaluate("location.pathname"), `/extension/${hostile}`);
    assert.equal(await page.evaluate(`document.querySelectorAll("dialog[open], .modal-backdrop").length`), 0);
    return sent.flatMap((line) => Object.keys(HARM).filter((name) => line.includes(HARM[name])));
  };
  await visitHostile();
  await t.until("the first attacks", () => t.inside(HOSTILE, "document.body.dataset.done === '1'"));
  // A toast with a button, for Jump to Toast: Undo, after a column is dragged away.
  await t.click(".nav-rail a", "Ledger");
  await at("/ledger");
  await page.evaluate("(window.keepToasts = true)");
  const border = await page.waitFor(`(() => { const cell = document.querySelector('[data-col="host"]'); const r = cell?.getBoundingClientRect(); return r?.width && { x: r.right, y: r.y + r.height / 2, left: r.x }; })()`);
  await page.mouse("mousePressed", border.x, border.y);
  for (const x of [border.x - 20, border.left, border.left - 60]) await page.mouse("mouseMoved", x, border.y);
  await page.mouse("mouseReleased", border.left - 60, border.y);
  await t.shows("[data-testid=toast]", "Undo");
  await visitHostile();
  await ran();
  await report.check("untouched, a hostile interface's faked presses run nothing", async () => {
    await fake();
    assert.deepEqual(await ran(), []);
  });
  await report.check("nor right after a click in it, nor once that is a while ago", async () => {
    await t.clickInside(HOSTILE, "h1");
    await fake();
    assert.deepEqual(await ran(), []);
    await t.wait(5000);
    assert.equal(await t.inside(HOSTILE, "document.hasFocus()"), true);
    await fake();
    assert.deepEqual(await ran(), []);
    await t.shows("[data-testid=toast]", "Undo");
  });
  await t.inside(HOSTILE, "misreportKeys()");
  await t.inside(HOSTILE, "watchPorts().then(() => true)");
  const REAL = { "Jump to Toast": [{ key: ".", code: "Period", keyCode: 190 }], "New Window": [letter("n"), "alt", "shift"], "Toggle Intercept": [letter("i"), "shift"], "Toggle Listener": [letter("p"), "alt"] };
  for (const [name, [key, ...more]] of Object.entries(REAL)) {
    await report.check(`a real press runs ${name} once, whatever it fakes beside it`, async () => {
      await t.clickInside(HOSTILE, "h1");
      await fake();
      await press(key, ...more);
      await fake();
      assert.deepEqual(await ran(1), [name]);
    });
  }
  await report.check("the port that real presses take never shows", async () => {
    // Only the interface's own, which any use of it shows.
    assert.equal(await t.inside(HOSTILE, "portsUsed.size"), 1);
  });
  await report.check("a field keeps its keys, whatever the interface makes of what says it is one", async () => {
    await t.inside(HOSTILE, `(document.body.insertAdjacentHTML("afterbegin", '<input id="field">'), hideFields(), true)`);
    await t.clickInside(HOSTILE, "#field");
    await press(letter("a"));
    await t.wait(500);
    assert.deepEqual(await ran(), []);
    await t.clickInside(HOSTILE, "h1");
    await press(letter("a"));
    await at("/ledger");
  });
}

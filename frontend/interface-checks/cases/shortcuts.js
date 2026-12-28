// The researcher's shortcuts with focus inside the example: which run, whose
// they are, and where the focus goes.
import assert from "node:assert/strict";

const TITLE = "Interface Example";
const MAC = process.platform === "darwin";
const MOD = MAC ? "meta" : "ctrl";
const letter = (key) => ({ key, code: `Key${key.toUpperCase()}`, keyCode: key.toUpperCase().charCodeAt(0) });
const digit = (key) => ({ key, code: `Digit${key}`, keyCode: key.charCodeAt(0) });
const ESCAPE = { key: "Escape", code: "Escape", keyCode: 27 };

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
    await press(letter("j"));
    await t.gone("[data-key-capture]");
    await save();
    await focusField();
    await press(letter("j"));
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
    await press(letter("j"));
    assert.match(await got(), /\+j$/);
    await press(digit("3"));
    await at("/ledger");
    assert.equal(await inside("window.kept"), true);
  });
}

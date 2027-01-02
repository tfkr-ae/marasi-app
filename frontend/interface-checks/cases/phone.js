// The example on a phone: clear of the bars and the keyboard, upright, on its
// side and unfolded, its way in and its menu, and the app's swipes and Back.
// Chrome stands in for Android here. The real phones' keyboards, bars and
// gestures need a simulator and an emulator.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { PHONE } from "../app.js";

export const phone = true;

const TITLE = "Interface Example";
const SIDE = { width: 844, height: 390, top: 0, right: 47, bottom: 21, left: 47 };
const UNFOLDED = { width: 840, height: 780, top: 40, right: 0, bottom: 24, left: 0 };
// Where to put pictures, for a person to look at.
const SHOTS = process.env.INTERFACE_SHOTS;

export default async function (t, report) {
  const { page } = t;
  const inside = (expression) => t.inside(TITLE, expression);
  const box = (selector) => page.evaluate(`(({ left, top, right, bottom }) => ({ left, top, right, bottom }))([...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => e.getClientRects().length)?.getBoundingClientRect() ?? {})`);
  const frame = () => box("[data-testid=interface-frame]");
  const where = () => page.evaluate("location.pathname");
  async function shoot(name) {
    if (!SHOTS) return;
    await t.wait(300);
    const { data } = await page.call("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, ...(await page.evaluate("({ width: innerWidth, height: innerHeight })")), scale: 2 } });
    fs.writeFileSync(path.join(SHOTS, `${name}.png`), Buffer.from(data, "base64"));
  }
  const more = () => t.click(".bottom-bar-more");
  async function openExample() {
    await t.hold(PHONE);
    await more();
    await t.click(".bottom-bar-sheet button", "Example");
    await t.shows("[data-testid=interface-frame]");
    await t.until("the example", () => inside("marasi.ready().then(() => true)"));
  }
  /** Waits until touches reach the interface: it is drawn, and nothing covers it. */
  async function touchable() {
    await t.until("the interface to be drawn", () => page.evaluate(`(() => { const frame = [...document.querySelectorAll("[data-testid=interface-frame]")].find((e) => e.getClientRects().length); return Boolean(frame) && !frame.closest("[inert]") && !document.querySelector("dialog[open]"); })()`));
    await inside("new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))");
    await t.wait(300);
  }
  /** Two fingers down the middle of the interface. */
  async function swipeDown() {
    await touchable();
    const { left, right, top } = await frame();
    const x = (left + right) / 2;
    const down = (at) => [0, 30, 60, 90, 120].map((dy) => [at, top + 80 + dy]);
    await t.touch(down(x - 40), down(x + 40));
  }
  const id = await t.install(t.folder("example"));
  // One that goes places of its own, which Back shouldn't be held up by.
  await t.install(
    t.folder("wander", {
      "manifest.json": JSON.stringify({ id: "tfkr/wander", name: "Wander", version: "1.0.0", permissions: [], min_api_level: 1, clients: { "marasi-app": { ui: "assets/index.html", sdk: 1 } } }),
      "assets/index.html": `<title>Wander</title><body>x<script>for (let i = 0; i < 5; i++) { try { history.pushState({}, "", "#" + i); } catch (err) { document.title = "Wander"; } location.hash = "at" + i; }</script>`,
    }),
  );

  await report.check("its tile is in More, and opens it", async () => {
    await openExample();
    assert.equal(await where(), `/extension/${id}`);
    assert.equal(await inside("marasi.ui.theme.compact"), true);
    await shoot("upright");
  });

  await report.check("rail badges render and clear on the rig tile inside mobile's More sheet", async () => {
    await inside(`marasi.ui.set_badge({ count: 4, tone: "error" })`);
    await more();
    await t.until("error count badge in More sheet", async () =>
      page.evaluate(`(() => {
        const badge = document.querySelector('[data-testid="bottom-bar-more-extension-${id}-badge"]');
        return badge?.textContent === "4" && badge?.dataset.tone === "error";
      })()`),
    );
    await inside(`marasi.ui.set_badge({ dot: true, tone: "warning" })`);
    await t.until("warning dot in More sheet", async () =>
      page.evaluate(`(() => {
        const dot = document.querySelector('[data-testid="bottom-bar-more-extension-${id}-dot"]');
        return dot?.dataset.tone === "warning" && !document.querySelector('[data-testid="bottom-bar-more-extension-${id}-badge"]');
      })()`),
    );
    await inside(`marasi.ui.set_badge(null)`);
    await t.until("badge cleared in More sheet", async () =>
      page.evaluate(`!document.querySelector('[data-testid="bottom-bar-more-extension-${id}-badge"]') && !document.querySelector('[data-testid="bottom-bar-more-extension-${id}-dot"]')`),
    );
    // Close More sheet.
    await more();
    await t.gone(".bottom-bar-sheet");
  });

  await report.check("it is clear of the bars, upright, on its side and unfolded", async () => {
    await t.holds(async () => {
      const { left, top, right, bottom } = await frame();
      const bar = await box(".bottom-bar");
      assert.deepEqual([left, top, right, bottom], [0, PHONE.top, PHONE.width, bar.top]);
    });
    for (const [name, held] of [["side", SIDE], ["unfolded", UNFOLDED]]) {
      await t.hold(held);
      await t.holds(async () => {
        const rail = await box(".nav-rail");
        const { left, top, right, bottom } = await frame();
        assert.deepEqual([left, top, right, bottom], [rail.right, held.top, held.width - held.right, held.height - held.bottom], name);
      });
      await shoot(name);
    }
    await t.hold(PHONE);
    await t.wait(200);
  });

  await report.check("the keyboard covers neither it nor the field in use", async () => {
    for (const [held, keyboard] of [[PHONE, 300], [SIDE, 220], [UNFOLDED, 300]]) {
      await t.hold(held);
      await t.wait(200);
      const field = "#stores textarea";
      await inside(`document.querySelector(${JSON.stringify(field)}).scrollIntoView({ block: "end" })`);
      await t.clickInside(TITLE, field);
      await t.hold({ ...held, keyboard });
      t.onStuck(async () => JSON.stringify([held, await frame(), await inside(`[document.activeElement.id || document.activeElement.tagName, innerHeight, document.querySelector(${JSON.stringify(field)}).getBoundingClientRect().toJSON()]`)]));
      await t.until("the field to be in view", async () => {
        const { bottom } = await frame();
        if (bottom > held.height - keyboard) return false;
        return inside(`(({ top, bottom }) => bottom <= innerHeight && top >= 0)(document.querySelector(${JSON.stringify(field)}).getBoundingClientRect())`);
      });
    }
    t.onStuck(null);
    await shoot("keyboard");
    await inside("document.activeElement.blur()");
    await t.hold(PHONE);
  });

  await report.check("two fingers down open the Marasi menu, with Reload and Manage", async () => {
    await t.hold(PHONE);
    await swipeDown();
    await t.shows("dialog[open] button", "Reload Interface");
    await t.shows("dialog[open] button", "Manage Rig");
    await shoot("menu");
    await inside("(window.kept = true)");
    await t.click("dialog[open] button", "Reload Interface");
    await t.until("a fresh one", async () => (await inside("window.kept !== true && marasi.ready().then(() => true)")) === true);
    await swipeDown();
    await t.click("dialog[open] button", "Manage Rig");
    await t.until("the Extensions page", async () => (await where()) === "/extensions");
  });

  await report.check("Back closes the menu, asks on_back, and times out if hung", async () => {
    const back = () => page.evaluate("window.marasiBack()");
    await more();
    await t.click(".bottom-bar-sheet button", "Rigging");
    await openExample();
    // Set rig to intercept Back and stay on the page.
    await inside(`(window.backSteps = 0, window.backMode = "stay")`);
    await swipeDown();
    await t.shows("dialog[open] button", "Reload Interface");
    // Menu closes BEFORE rig's on_back runs.
    assert.equal(await back(), true);
    await t.gone("dialog[open]");
    assert.equal(await inside("window.backSteps"), 0);
    // Next Back goes to the rig, which handles it and stays on the page.
    assert.equal(await back(), true);
    await t.until("the rig handled Back", async () => (await inside("window.backSteps")) === 1);
    assert.match(await where(), /^\/extension\//);
    // One finger scrolls it again.
    await touchable();
    const { left, top } = await frame();
    await t.touch([500, 400, 300, 200].map((y) => [left + 200, top + y]));
    await t.until("it to scroll", () => inside(`document.querySelector("main").scrollTop > 0`));
    // When on_back returns false, Back leaves the interface.
    await inside(`(window.backMode = "pass")`);
    assert.equal(await back(), true);
    await t.until("the page before", async () => (await where()) === "/extensions");
    // A hung on_back handler cannot trap Back: bounded timeout still leaves.
    await openExample();
    await inside(`(window.backMode = "hang")`);
    assert.equal(await back(), true);
    await t.until("timeout leaves the hung rig", async () => (await where()) === "/extensions");
    // Its own history is not the app's.
    await more();
    await t.click(".bottom-bar-sheet button", "Wander");
    await t.until("it", () => t.inside("Wander", "marasi.ready().then(() => true)"));
    assert.equal(await back(), true);
    await t.until("the page before Wander", async () => (await where()) === "/extensions");
  });

  await report.check("it fits the width, and is easy to touch, in light and dark", async () => {
    await openExample();
    for (const mode of ["light", "dark"]) {
      await page.evaluate(`(async () => { if (document.documentElement.classList.contains("dark") !== ${mode === "dark"}) document.querySelector("[data-testid=bottom-bar-scheme], .bottom-bar-sheet [aria-label^='Color Scheme'], [data-testid=color-scheme-tile]").click(); })()`);
      await t.until(mode, async () => (await inside("marasi.ui.theme.mode")) === mode);
      const found = await inside(`(() => {
        const wide = [...document.querySelectorAll("main > section")].filter((e) => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > innerWidth + 1).map((e) => e.id);
        const small = [...document.querySelectorAll(".m-btn, .m-icon-btn, .m-input, .m-select, .m-segments, [role=tab]")].filter((e) => e.getBoundingClientRect().height < 36).map((e) => e.className || e.textContent);
        const flashes = [...document.querySelectorAll("button, a, input")].filter((e) => getComputedStyle(e).webkitTapHighlightColor !== "rgba(0, 0, 0, 0)").length;
        const [one, two] = [...document.querySelectorAll("#look .m-pane")].map((e) => e.getBoundingClientRect());
        return { wide, small, flashes, stacked: two.top >= one.bottom - 1 && two.width === one.width };
      })()`);
      assert.deepEqual(found, { wide: [], small: [], flashes: 0, stacked: true }, mode);
      await inside(`document.querySelector("#look").scrollIntoView()`);
      await shoot(`${mode}-look`);
      await inside(`document.querySelector("#look .m-tabs").scrollIntoView()`);
      await shoot(`${mode}-panes`);
    }
  });
  await report.check("send_to_cyberchef is refused with unsupported on phone width", async () => {
    const code = await inside(`marasi.ui.send_to_cyberchef("hello").then(() => "ok", (err) => err.code)`);
    assert.equal(code, "unsupported");
  });

  await report.check("show_menu renders mobile bottom action sheet with 44px+ rows and dismisses on Android Back", async () => {
    const back = () => page.evaluate("window.marasiBack()");
    await inside(`document.querySelector("#workbench").scrollIntoView({ block: "start" })`);
    await inside(`document.querySelector("#workbench [data-do=menu]").click()`);
    await t.until("mobile action sheet open", () => inside(`Boolean(document.querySelector("[data-m-sheet][data-open=true]"))`));

    const sheetStats = await inside(`(() => {
      const sheet = document.querySelector("[data-m-sheet]");
      const items = [...sheet.querySelectorAll("[data-m-sheet-item]")];
      const title = sheet.querySelector("[data-m-sheet-title]")?.textContent ?? "";
      return {
        minItemHeight: Math.min(...items.map((el) => Math.round(el.getBoundingClientRect().height))),
        hasTitle: title === "Row <b>actions</b>" && sheet.querySelector("[data-m-sheet-title] b") === null,
        hasDesc: Boolean(sheet.querySelector("[data-m-sheet-desc]")?.textContent),
      };
    })()`);
    assert.ok(sheetStats.minItemHeight >= 44, `expected sheet items >= 44px, got ${sheetStats.minItemHeight}`);
    assert.equal(sheetStats.hasTitle, true);
    assert.equal(sheetStats.hasDesc, true);
    await shoot("phone-sheet-dark");

    // Android Back dismisses the action sheet without leaving the rig page.
    assert.equal(await back(), true);
    await t.until("mobile sheet dismissed by Back", () => inside(`!document.querySelector("[data-m-sheet]")`));
    assert.equal(await inside(`window.lastMenuChoice`), null);
    assert.match(await where(), /^\/extension\//);

    // Virtual table renders touch-sized pooled rows on phone width without horizontal section overflow.
    await inside(`document.querySelector("#workbench [data-do=vtable-load]").click()`);
    const vtStats = await inside(`(() => {
      const section = document.querySelector("#workbench");
      const rows = section.querySelectorAll("[data-m-vtable-row]");
      const first = [...rows].find((r) => !r.hidden);
      return {
        pooled: rows.length,
        rowHeight: Math.round(first.getBoundingClientRect().height),
        noOverflow: section.scrollWidth <= section.clientWidth + 1,
      };
    })()`);
    assert.ok(vtStats.pooled > 0 && vtStats.pooled < 60);
    assert.equal(vtStats.rowHeight, 32);
    assert.equal(vtStats.noOverflow, true);
  });

  await report.check("theme.mobile, dock overlay, and pair_view mobile stage work with Android Back on phone", async () => {
    const back = () => page.evaluate("window.marasiBack()");
    // Reset the page.html Back helper left in "hang" by the earlier timeout check.
    await inside(`(window.backMode = "pass")`);
    // theme.mobile is true on phone and carries editor_prefs.
    const themeInfo = await inside(`({ compact: marasi.ui.theme.compact, mobile: marasi.ui.theme.mobile, wrapMode: marasi.ui.theme.editor_prefs.wrap_mode })`);
    assert.deepEqual(themeInfo, { compact: true, mobile: true, wrapMode: "auto" });

    // Dock opens as phone overlay, closes on Android Back without leaving the page.
    await inside(`window.exampleDock.expand()`);
    assert.equal(await inside(`window.exampleDock.state.collapsed`), false);
    assert.equal(await back(), true);
    await t.until("dock closed by Back", async () => (await inside(`window.exampleDock.state.collapsed`)) === true);
    assert.match(await where(), /^\/extension\//);

    // Pair view renders unified mobile stage; corner toggle opens right Actions slide-over, Back closes it.
    await inside(`document.querySelector("#example-pair-view").scrollIntoView({ block: "start" })`);
    const pvMobile = await inside(`(() => {
      const pv = document.querySelector("#example-pair-view [data-m-pair-view]");
      document.querySelector('#example-pair-view [data-m-pv-corner="right"]').click();
      return {
        mode: pv.getAttribute("data-mode"),
        rightOpen: !document.querySelector('#example-pair-view [data-m-pv-column="right"]').inert,
        tabs: document.querySelectorAll('#example-pair-view [data-m-pv-mobile-tabs] [role="tab"]').length,
      };
    })()`);
    assert.deepEqual(pvMobile, { mode: "compact", rightOpen: true, tabs: 3 });
    await shoot("phone-pair-view");
    assert.equal(await back(), true);
    await t.until("pair view rail closed by Back", () =>
      inside(`document.querySelector('#example-pair-view [data-m-pv-column="right"]').inert === true`),
    );
    assert.match(await where(), /^\/extension\//);
  });
}

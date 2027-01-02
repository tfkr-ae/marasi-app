// Desktop end-to-end checks for `marasi.ui.show_menu` and `marasi.ui.create_virtual_table`
// in headless Chrome against a real Marasi service (Light and Dark modes).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const TITLE = "Interface Example";
const SHOTS = process.env.INTERFACE_SHOTS;

export default async function (t, report) {
  const { page } = t;
  const inside = (expression) => t.inside(TITLE, expression);
  async function shoot(name) {
    if (!SHOTS) return;
    await t.wait(150);
    const { data } = await page.call("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(path.join(SHOTS, `${name}.png`), Buffer.from(data, "base64"));
  }

  await t.install(t.folder("example"));
  await t.click("[data-testid=interface-tile]", "Example");
  await t.shows("[data-testid=interface-page]");
  await t.until("the example interface", () => inside("marasi.ready().then(() => true)"));

  await report.check("show_menu clamps to viewport, navigates by keyboard, restores focus, and renders text safely", async () => {
    await inside(`document.querySelector("#workbench").scrollIntoView({ block: "start" })`);
    await t.clickInside(TITLE, "#workbench [data-do=menu]");

    await t.until("desktop menu open", () => inside(`Boolean(document.querySelector("[data-m-menu]"))`));
    const metrics = await inside(`(() => {
      const m = document.querySelector("[data-m-menu]");
      const r = m.getBoundingClientRect();
      const danger = m.querySelector('[data-menu-id="delete"]');
      return {
        inBounds: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
        rawHtmlEscaped: danger.querySelector("[data-m-menu-label]").textContent === "Delete <b>row</b>" && danger.querySelector("b") === null,
        hasIcons: m.querySelectorAll("[data-m-menu-icon] svg").length >= 3,
      };
    })()`);
    assert.deepEqual(metrics, { inBounds: true, rawHtmlEscaped: true, hasIcons: true });
    await shoot("desktop-workbench-light");

    // Keyboard navigation: ArrowDown -> Enter selects first item and restores focus.
    await inside(`(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    })()`);
    await t.until("menu resolved to retest", async () => (await inside(`window.lastMenuChoice`)) === "retest");
    assert.equal(await inside(`document.activeElement === document.querySelector("#workbench [data-do=menu]")`), true);

    // Single active menu invariant: opening a second menu resolves the first with null.
    const singleActive = await inside(`(async () => {
      const p1 = marasi.ui.show_menu([{ id: "one", label: "One" }], { x: innerWidth - 10, y: innerHeight - 10 });
      const p2 = marasi.ui.show_menu([{ id: "two", label: "Two" }], { x: innerWidth - 10, y: innerHeight - 10 });
      const r1 = await p1;
      const m = document.querySelector("[data-m-menu]");
      const rect = m.getBoundingClientRect();
      const clamped = rect.right <= innerWidth && rect.bottom <= innerHeight && rect.left >= 0 && rect.top >= 0;
      const count = document.querySelectorAll("[data-m-menu]").length;
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      const r2 = await p2;
      return { r1, r2, clamped, count };
    })()`);
    assert.deepEqual(singleActive, { r1: null, r2: null, clamped: true, count: 1 });
  });

  await report.check("create_virtual_table pools 5,000 rows, preserves scroll on prepend, sorts, and pairs right-click with show_menu", async () => {
    await inside(`document.querySelector("#workbench [data-do=vtable-load]").click()`);
    const stats = await inside(`(() => {
      const host = document.querySelector("#workbench [data-vtable-host]");
      const table = host.querySelector("[data-m-vtable-table]");
      const rows = host.querySelectorAll("[data-m-vtable-row]");
      const fillCell = host.querySelector("[data-m-vtable-row]:not([hidden]) td.m-fill");
      return {
        rowCount: table.getAttribute("aria-rowcount"),
        pooledNodes: rows.length,
        hasStickyHead: getComputedStyle(host.querySelector("[data-m-vtable-head]")).position === "sticky",
        fillWidth: Math.round(fillCell.getBoundingClientRect().width),
      };
    })()`);
    assert.equal(stats.rowCount, "5000");
    assert.ok(stats.pooledNodes > 0 && stats.pooledNodes < 60, `expected pooled rows < 60, got ${stats.pooledNodes}`);
    assert.equal(stats.hasStickyHead, true);
    assert.ok(stats.fillWidth > 200, `expected .m-fill column width > 200px, got ${stats.fillWidth}`);

    // Scroll down, prepend row, verify scroll position preserved without jumping.
    const preserved = await inside(`(() => {
      const scroller = document.querySelector("#workbench [data-m-vtable]");
      scroller.scrollTop = 2600;
      const before = scroller.scrollTop;
      document.querySelector("#workbench [data-do=vtable-prepend]").click();
      return { before, after: scroller.scrollTop, diff: scroller.scrollTop - before };
    })()`);
    assert.equal(preserved.diff, 26);

    // Sort click updates aria-sort and fires on_sort.
    await inside(`document.querySelector('#workbench th[data-col-id="num"]').click()`);
    assert.equal(await inside(`document.querySelector('#workbench th[data-col-id="num"]').getAttribute("aria-sort")`), "ascending");
    assert.deepEqual(await inside(`window.vtableEvents.sort.at(-1)`), { column_id: "num", direction: "asc" });

    // Right-click on a virtual row triggers on_row_context and opens show_menu.
    await inside(`(() => {
      const row = document.querySelector("#workbench [data-m-vtable-row]:not([hidden])");
      const r = row.getBoundingClientRect();
      row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + 260, clientY: r.top + 10 }));
    })()`);
    await t.until("context menu opened from virtual row", () => inside(`Boolean(document.querySelector("[data-m-menu]"))`));

    // Capture Dark mode screenshot while context menu + virtual table are both visible.
    if (SHOTS) {
      await t.click("[data-testid=color-scheme-tile]");
      await t.until("dark theme", async () => (await inside("marasi.ui.theme.mode")) === "dark");
      await shoot("desktop-workbench-dark");
      await t.click("[data-testid=color-scheme-tile]");
      await t.until("light theme", async () => (await inside("marasi.ui.theme.mode")) === "light");
    }

    await inside(`window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))`);
    await t.until("context menu dismissed", () => inside(`!document.querySelector("[data-m-menu]")`));
  });

  await report.check("icon, create_split, create_dock, and create_pager work cleanly on desktop", async () => {
    const layoutCheck = await inside(`(() => {
      const section = document.querySelector("#workbench");
      const icons = section.querySelectorAll("[data-icon-row] svg[data-m-icon]").length;
      const strip = section.querySelector("[data-m-dock-strip]");
      const stripWidth = Math.round(strip.getBoundingClientRect().width);
      // Expand dock via strip search button and verify search_input receives focus.
      section.querySelector("[data-m-dock-search]").click();
      return {
        icons,
        stripWidth,
        expanded: !window.exampleDock.state.collapsed,
        panelWidth: Math.round(section.querySelector("[data-m-dock-panel]").getBoundingClientRect().width),
      };
    })()`);
    assert.equal(layoutCheck.icons, 5);
    assert.equal(layoutCheck.stripWidth, 44);
    assert.equal(layoutCheck.expanded, true);
    assert.equal(layoutCheck.panelWidth, 220);

    await t.until("dock search focused", () => inside(`document.activeElement === window.exampleDockSearch`));

    // Collapse dock back, test split keyboard resize, and test pager tabs.
    const interactions = await inside(`(() => {
      window.exampleDock.collapse();
      const collapsed = window.exampleDock.state.collapsed;
      const handle = document.querySelector("#workbench [data-m-split-handle]");
      const beforeRatio = window.exampleSplit.ratio;
      handle.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
      const afterRatio = window.exampleSplit.ratio;
      const detailsTab = document.querySelector('#workbench [data-m-pager-tabs] [data-pane-id="details"]');
      detailsTab.click();
      return {
        collapsed,
        ratioGrew: afterRatio > beforeRatio,
        pagerActive: window.examplePager.active,
        detailsSelected: detailsTab.getAttribute("aria-selected"),
      };
    })()`);
    assert.deepEqual(interactions, {
      collapsed: true,
      ratioGrew: true,
      pagerActive: "details",
      detailsSelected: "true",
    });

    if (SHOTS) {
      await inside(`document.querySelector("#editor").scrollIntoView({ block: "start" })`);
      await shoot("desktop-pair-view-light");
      await t.click("[data-testid=color-scheme-tile]");
      await t.until("dark theme", async () => (await inside("marasi.ui.theme.mode")) === "dark");
      await shoot("desktop-pair-view-dark");
      await t.click("[data-testid=color-scheme-tile]");
      await t.until("light theme", async () => (await inside("marasi.ui.theme.mode")) === "light");
    }
  });
}

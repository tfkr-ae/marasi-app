// The SDK's styles and `ui.theme`: the example beside the app's own
// components in light and dark, what follows the app live, and the first paint.
import assert from "node:assert/strict";
import { METHOD_CLASS, neutralVariant, primaryVariant, statusClass, tertiaryVariant } from "../../src/lib/launchpad/format.js";
import { SEVERITY_BADGE } from "../../src/lib/logbook/severityColors.js";

const TITLE = "Interface Example";
const MOD = process.platform === "darwin" ? "meta" : "ctrl";
const PLUS = { key: "=", code: "Equal", keyCode: 187 };

// How `element` looks: what can differ from the app's component. A colour is
// what it paints over white, since the same one can be written in many ways.
const LOOK = `(element) => {
  const s = getComputedStyle(element);
  const canvas = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d");
  const paint = (color) => {
    canvas.fillStyle = "#fff";
    canvas.fillRect(0, 0, 1, 1);
    canvas.fillStyle = color;
    canvas.fillRect(0, 0, 1, 1);
    return [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3).join();
  };
  return {
    color: paint(s.color), background: paint(s.backgroundColor),
    font: [s.fontSize, s.fontWeight, s.fontFamily.split(",")[0]].join(" "),
    padding: [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].join(" "),
    height: Math.round(element.getBoundingClientRect().height * 10) / 10,
    radius: s.borderTopLeftRadius, opacity: s.opacity,
  };
}`;

// Whether no transition runs, once a frame has had the time to start one.
const SETTLED = `new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))).then(() => !document.getAnimations().some((a) => a instanceof CSSTransition && a.playState === "running"))`;

// The app's class strings beside the example's element. The rest of the
// comparison is with components on the app's own pages.
const madeOf = (light) => ({
  "[data-look=x] .m-btn-primary": `btn btn-sm ${primaryVariant(light)}`,
  "[data-look=x] .m-btn:not([class*=m-btn-])": `btn btn-sm ${neutralVariant(light)}`,
  "[data-look=x] .m-btn-tertiary": `btn btn-sm ${tertiaryVariant(light)}`,
  "[data-look=x] .m-badge:not([class*=m-badge-])": "badge variant-soft px-1.5 py-0.5 text-3xs",
  ...Object.fromEntries(Object.entries(SEVERITY_BADGE).map(([severity, classes]) => [`[data-look=x] .m-badge-${severity.toLowerCase()}`, `badge px-1.5 py-0.5 text-3xs font-bold ${classes}`])),
});
const inkOf = {
  ...Object.fromEntries(["POST", "PUT", "PATCH", "DELETE"].map((method) => [`.m-method-${method}`, METHOD_CLASS[method]])),
  ".m-status-2xx": statusClass(200),
  ".m-status-3xx": statusClass(302),
  ".m-status-4xx": statusClass(404),
  ".m-status-5xx": statusClass(500),
};

const page0 = (id, html, more) => ({
  "manifest.json": JSON.stringify({ id: `tfkr/${id}`, name: html.match(/<title>(.*?)</)[1], version: "1.0.0", permissions: [], min_api_level: 1, clients: { "marasi-app": { ui: "assets/index.html", sdk: 1, ...more } } }),
  "assets/index.html": html,
});

export default async function (t, report) {
  const { page } = t;
  const inside = (expression) => t.inside(TITLE, expression);
  // Nothing while it isn't open yet.
  const theme = async () => (await inside("({ ...marasi.ui.theme })")) ?? {};
  const open = async (name) => {
    await t.click("[data-testid=interface-tile]", name);
    await t.shows("[data-testid=interface-page]");
  };
  const flip = () => t.click("[data-testid=color-scheme-tile]");
  const light = () => page.evaluate(`!document.documentElement.classList.contains("dark")`);
  const styled = {
    id: "tfkr/fields",
    name: "Fields",
    version: "1.0.0",
    permissions: [],
    min_api_level: 1,
    settings: [
      { key: "host", label: "Host", type: "text", default: "" },
      { key: "method", label: "Method", type: "choice", choices: ["GET", "POST"], default: "GET" },
      { key: "live", label: "Live", type: "boolean", default: true },
    ],
  };
  await t.install(t.folder("fields", { "manifest.json": JSON.stringify(styled) }));
  await t.install(t.folder("example"));
  if (!(await light())) await flip();

  // What the app's page and the example each look like, by the example's selector.
  async function compare(mode) {
    const isLight = mode === "light";
    await t.click(".nav-rail a", "Rigging");
    await t.click("[data-testid=extension-row]", "Fields");
    await t.shows("[data-testid=extension-settings]", "Host");
    const real = {
      ".m-input": "[data-testid=extension-settings] input[name=host]",
      ".m-select": "[data-testid=extension-settings] select[name=method]",
      ".m-switch": "[data-testid=extension-settings] .slide-toggle-track",
      ".m-tabs [aria-selected=true]": "[role=tablist] [role=tab][aria-selected=true]",
      ".m-tabs [aria-selected=false]": "[role=tablist] [role=tab][aria-selected=false]",
    };
    // The app's transitions end first.
    await page.waitFor(SETTLED);
    const app = await page.evaluate(`(() => {
      const look = ${LOOK};
      const box = document.body.appendChild(document.createElement("div"));
      const made = (tag) => ([selector, classes]) => {
        const element = box.appendChild(Object.assign(document.createElement(tag), { className: classes, textContent: "x" }));
        return [selector, look(element)];
      };
      const looks = {
        ...Object.fromEntries(Object.entries(${JSON.stringify(real)}).map(([selector, own]) => [selector, look(document.querySelector(own))])),
        ...Object.fromEntries(Object.entries(${JSON.stringify(madeOf(isLight))}).map(made("button"))),
        ...Object.fromEntries(Object.entries(${JSON.stringify(inkOf)}).map(made("span"))),
        body: { background: look(document.body).background, color: look(document.body).color },
      };
      box.remove();
      return looks;
    })()`);
    await t.click(".nav-rail a", "Ledger");
    await t.shows(".ledger-header");
    const header = await page.evaluate(`(${LOOK})(document.querySelector(".ledger-header"))`);
    // Tailwind's name for the same font, which only some browsers know.
    app[".m-table th"] = { font: header.font.replace("ui-sans-serif", "system-ui"), color: header.color, background: header.background, height: header.height };
    await open("Example");
    await t.until("the example's scheme", async () => (await theme()).mode === mode);
    await t.until("its transitions to end", () => inside(SETTLED));
    await inside(`(document.querySelector("#look").dataset.look = "x")`);
    const its = await inside(`Object.fromEntries(${JSON.stringify(Object.keys(app))}.map((selector) => {
      const element = document.querySelector(selector === "body" || selector.startsWith("[") ? selector : "#look " + selector);
      return [selector, element && (${LOOK})(element)];
    }))`);
    const differ = [];
    for (const [selector, look] of Object.entries(app)) {
      // An example's cell has the table's own font and size.
      const keys = selector in inkOf ? ["color"] : Object.keys(look);
      for (const key of keys) if (look[key] !== its[selector]?.[key]) differ.push(`${selector} ${key}: ${its[selector]?.[key]}, the app has ${look[key]}`);
    }
    assert.deepEqual(differ, []);

    // Compact controls, splitters, pager, diff tokens, and workbench surfaces in light & dark.
    const extras = await inside(`(() => {
      const root = getComputedStyle(document.documentElement);
      const rect = (sel) => document.querySelector("#look " + sel).getBoundingClientRect();
      const style = (sel) => getComputedStyle(document.querySelector("#look " + sel));
      return {
        btnSmShorter: rect(".m-btn-sm").height < rect(".m-btn:not(.m-btn-sm)").height,
        inputSmHeight: Math.round(rect(".m-input-sm").height),
        selectSmHeight: Math.round(rect(".m-select-sm").height),
        splitterHCursor: style(".m-splitter-h").cursor,
        splitterVCursor: style(".m-splitter-v").cursor,
        pagerSnap: style(".m-pager").scrollSnapType,
        pagerOverscroll: style(".m-pager").overscrollBehaviorX,
        pagerPaneCount: document.querySelectorAll("#look .m-pager-pane").length,
        diffAdd: root.getPropertyValue("--m-diff-add").trim() !== "",
        diffDel: root.getPropertyValue("--m-diff-del").trim() !== "",
        diffAddText: root.getPropertyValue("--m-diff-add-text").trim() !== "",
        diffDelText: root.getPropertyValue("--m-diff-del-text").trim() !== "",
        diffAddBgDistinct: style("[data-look-diff-add]").backgroundColor !== style("[data-look-diff-del]").backgroundColor,
        cardBorder: style(".m-card").borderTopStyle,
        chipActive: style(".m-chip[aria-pressed='true']").borderTopColor !== style(".m-chip[aria-pressed='false']").borderTopColor,
        emptyAlign: style(".m-empty").textAlign,
        kbdFont: style(".m-kbd").fontFamily,
      };
    })()`);
    assert.equal(extras.btnSmShorter, true, `${mode}: .m-btn-sm should be shorter than .m-btn`);
    assert.equal(extras.inputSmHeight, 24, `${mode}: .m-input-sm height`);
    assert.equal(extras.selectSmHeight, 24, `${mode}: .m-select-sm height`);
    assert.equal(extras.splitterHCursor, "col-resize", `${mode}: .m-splitter-h cursor`);
    assert.equal(extras.splitterVCursor, "row-resize", `${mode}: .m-splitter-v cursor`);
    assert.match(extras.pagerSnap, /x.*mandatory/, `${mode}: .m-pager scroll-snap-type`);
    assert.equal(extras.pagerOverscroll, "contain", `${mode}: .m-pager overscroll-behavior-x`);
    assert.equal(extras.pagerPaneCount, 2, `${mode}: .m-pager-pane count`);
    assert.deepEqual(
      { diffAdd: extras.diffAdd, diffDel: extras.diffDel, diffAddText: extras.diffAddText, diffDelText: extras.diffDelText, diffAddBgDistinct: extras.diffAddBgDistinct },
      { diffAdd: true, diffDel: true, diffAddText: true, diffDelText: true, diffAddBgDistinct: true },
      `${mode}: diff tokens`,
    );
    assert.equal(extras.cardBorder, "solid", `${mode}: .m-card border`);
    assert.equal(extras.chipActive, true, `${mode}: .m-chip active border`);
    assert.equal(extras.emptyAlign, "center", `${mode}: .m-empty align`);
    assert.ok(extras.kbdFont.length > 0, `${mode}: .m-kbd font`);
  }

  await report.check("light: the example matches the app's components", () => compare("light"));
  await report.check("dark, turned on while it is open: it follows, and matches", async () => {
    await inside("(window.kept = true)");
    await flip();
    await t.until("dark", async () => (await theme()).mode === "dark");
    assert.match(await inside("document.querySelector('[data-show=theme]').textContent"), /^dark, 1×/);
    assert.equal(await inside("getComputedStyle(document.body).backgroundColor"), await page.evaluate("getComputedStyle(document.body).backgroundColor"));
    await compare("dark");
    assert.equal(await inside("window.kept"), true);
  });

  await report.check("text size follows live", async () => {
    await page.press(PLUS, [MOD]);
    await t.until("the larger text", async () => (await theme()).text_scale === 1.125);
    const root = "getComputedStyle(document.documentElement).fontSize";
    assert.equal(await inside(root), "18px");
    assert.equal(await page.evaluate(root), "18px");
    await page.press({ key: "0", code: "Digit0", keyCode: 48 }, [MOD]);
    await t.until("the default text", async () => (await theme()).text_scale === 1);
  });

  await report.check("a highlight's colour follows live", async () => {
    await page.press({ key: ",", code: "Comma", keyCode: 188 }, [MOD]);
    await t.click("nav[aria-label='Settings sections'] button", "Highlights");
    await page.evaluate(`(() => { const e = document.querySelector("[data-highlight='1'] input[type=color]"); e.value = "#123456"; e.dispatchEvent(new Event("change", { bubbles: true })); })()`);
    await t.until("the new colour", async () => (await theme()).highlights?.[1] === "#123456");
    assert.match(await inside("getComputedStyle(document.querySelector('#look .m-highlight-1')).boxShadow"), /rgb\(18, 52, 86\)/);
  });

  // What it saw at its first script, and at its first frame.
  const first = `<script>
    const seen = { mode: marasi.ui.theme.mode, html: document.documentElement.dataset.mTheme, highlight: marasi.ui.theme.highlights[1] };
    requestAnimationFrame(() => (window.first = { ...seen, page: getComputedStyle(document.body).backgroundColor }));
  </script>`;
  await report.check("the first paint has the app's look", async () => {
    await t.install(t.folder("first", page0("first", `<title>First</title><body>x${first}`)));
    await open("First");
    const seen = await t.until("its first frame", () => t.inside("First", "window.first"));
    assert.deepEqual(seen, { mode: "dark", html: "dark", highlight: "#123456", page: "rgb(23, 25, 29)" });
  });
  await report.check("styles: false leaves the CSS out, and ui.theme works", async () => {
    await t.install(t.folder("plain", page0("plain", `<title>Plain</title><body><button class="m-btn">x</button>`, { styles: false })));
    await open("Plain");
    const got = await t.until("it", () => t.inside("Plain", "marasi.ready().then(() => ({ styles: document.styleSheets.length, variable: getComputedStyle(document.documentElement).getPropertyValue('--m-primary-500'), mode: marasi.ui.theme.mode }))"));
    assert.deepEqual(got, { styles: 0, variable: "", mode: "dark" });
    await flip();
    await t.until("light", () => t.inside("Plain", "marasi.ui.theme.mode === 'light' && document.documentElement.dataset.mTheme === 'light'"));
  });
  await report.check("its own CSS wins over the styles", async () => {
    await t.install(t.folder("plain", page0("own", `<title>Own</title><style>button { color: rgb(1, 2, 3) }</style><body><button class="m-btn m-btn-primary">x</button>`)));
    await open("Own");
    assert.equal(await t.until("it", () => t.inside("Own", "getComputedStyle(document.querySelector('button')).color")), "rgb(1, 2, 3)");
  });
  await report.check("the keyboard's place shows: over a sticky heading, whole, and on fields in high contrast", async () => {
    const rows = Array.from({ length: 60 }, (_, i) => `<tr><td><button>${i}</button></td></tr>`).join("");
    const html = `<title>Focus</title><body><input class="m-input"><button class="m-icon-btn">i</button><div class="m-tabs" role="tablist"><button role="tab" aria-selected="true">T</button></div><div class="m-segments"><button aria-checked="false">S</button></div><div class="m-pane-body" style="height: 200px"><table class="m-table"><thead><tr><th>#</th></tr></thead><tbody>${rows}</tbody></table></div>`;
    await t.install(t.folder("plain", page0("focus", html)));
    await open("Focus");
    await t.until("it", () => t.inside("Focus", "document.querySelectorAll('tr').length === 61"));
    // The keyboard was used last, or no ring would show.
    await t.clickInside("Focus", "input");
    await page.press({ key: "Tab", code: "Tab", keyCode: 9 });
    const seen = await t.inside("Focus", `(() => {
      const look = (selector) => { const e = document.querySelector(selector); e.focus(); const s = getComputedStyle(e); return [s.outlineStyle, s.outlineOffset, s.opacity].join(" "); };
      return { field: look("input"), icon: look(".m-icon-btn"), tab: look("[role=tab]"), segment: look(".m-segments button"), row: look("td button") };
    })()`);
    assert.deepEqual(seen, { field: "solid -2px 1", icon: "solid 0px 1", tab: "solid -2px 1", segment: "solid -2px 1", row: "solid -2px 1" });
    const under = await t.inside("Focus", `(() => {
      const buttons = [...document.querySelectorAll("td button")];
      buttons.at(-1).focus();
      return [40, 20, 3].map((i) => (buttons[i].focus(), buttons[i].getBoundingClientRect().top - document.querySelector("th").getBoundingClientRect().bottom));
    })()`);
    assert.ok(under.every((px) => px >= 0), `under the heading by ${under}`);
  });
  await report.check("the class list's own example works by the keyboard", async () => {
    await open("Example");
    const press = (key) => page.press({ key, code: key, keyCode: { ArrowRight: 39, ArrowDown: 40, End: 35 }[key] });
    await t.clickInside(TITLE, "#look h2");
    await inside("(document.querySelector('#look [role=tab]').focus(), true)");
    await press("ArrowRight");
    assert.equal(await inside("document.activeElement.textContent.slice(0, 20) + document.querySelector('#look-rules').hidden + document.querySelector('#look-requests').hidden"), "Rulesfalsetrue");
    await press("ArrowRight");
    await inside("(document.querySelector('#look [role=grid] tr[aria-selected=true]').focus(), true)");
    await press("ArrowDown");
    await press("End");
    assert.deepEqual(await inside("[...document.querySelectorAll('#look tbody tr')].map((e) => [e.ariaSelected, e.tabIndex, e === document.activeElement].join())"), [...Array(6).fill("false,-1,false"), "true,0,true"]);
  });
}

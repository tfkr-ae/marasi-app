// An interface and the app's page, with real clicks in its frame: toasts,
// navigation, copying, saving and links. What leaves the app goes to a log
// (t.outside).
import assert from "node:assert/strict";

const EXAMPLE = "Interface Example";
const HOSTILE = "Interface Hostile";
const ESCAPE = { key: "Escape", code: "Escape", keyCode: 27 };

export default async function (t, report) {
  const { page } = t;
  await t.install(t.folder("example"));
  const status = () => t.inside(EXAMPLE, "document.querySelector('#page [role=status]').textContent");
  const says = (text) => t.until(`"${text}"`, async () => (await status()) === text);
  const press = (what) => t.clickInside(EXAMPLE, `#page [data-do=${what}]`);
  const script = (what) => t.inside(EXAMPLE, `document.querySelector("#page [data-do=${what}]").click()`);
  const prompts = () => page.evaluate(`document.querySelectorAll("[data-testid=open-link]").length`);
  const visit = async (label, title) => {
    await t.click("[data-testid=interface-tile]", label);
    await t.until(title, () => t.inside(title, "1"));
  };
  const last = () => t.outside().at(-1);

  await visit("Example", EXAMPLE);
  await report.check("a click on the app's own page doesn't count for the interface", async () => {
    await script("copy");
    await says("copy: needs_click");
  });
  await report.check("a toast says whose it is", async () => {
    await script("toast");
    await t.shows("[data-testid=toast]", "Interface Example: Saved by the example");
  });
  await report.check("copying and saving work after a real click", async () => {
    await press("copy");
    await says("copy: null");
    assert.deepEqual(last(), { did: "copy", what: "Copied by the example" });
    await press("save");
    await says("save: true");
    assert.deepEqual(last(), { did: "save", what: "example.csv", content: Buffer.from("id,name\n1,é\n").toString("base64") });
  });
  await report.check("a few seconds after the click it is refused", async () => {
    const before = t.outside().length;
    await press("late");
    await t.until("the refusal", async () => (await status()) === "late: needs_click");
    assert.equal(t.outside().length, before);
  });

  const link = "#page a[href^=https]";
  await report.check("a link asks first, showing the address, and Open waits for the prompt to be read", async () => {
    const before = t.outside().length;
    // Seen as it appears: Open turns on a second later, which may be over by the time this looks.
    await page.evaluate(`(() => { const watch = new MutationObserver(() => { const open = document.querySelector("[data-testid=open-link] footer button:last-child"); if (open) { window.openAtFirst = open.disabled; watch.disconnect(); } }); watch.observe(document.body, { childList: true, subtree: true }); })()`);
    await t.clickInside(EXAMPLE, link);
    await t.shows("[data-testid=open-link-address]", "https://example.com/docs?from=example");
    assert.equal(await page.evaluate("window.openAtFirst"), true);
    assert.equal(await page.evaluate("document.activeElement.textContent"), "Cancel");
    assert.equal(t.outside().length, before);
    await page.waitFor(`!document.querySelector("[data-testid=open-link] footer button:last-child").disabled`);
    await t.click("[data-testid=open-link] button", "Open");
    await t.until("the browser", () => last().did === "open");
    assert.deepEqual(last(), { did: "open", what: "https://example.com/docs?from=example" });
    await t.gone("[data-testid=open-link]");
  });
  await report.check("Copy copies the address, and Escape does nothing", async () => {
    await t.clickInside(EXAMPLE, link);
    await t.click("[data-testid=open-link] button", "Copy");
    await t.until("the copy", () => last().did === "copy" && last().what.startsWith("https://example.com/docs"));
    await t.gone("[data-testid=open-link]");
    const before = t.outside().length;
    await t.clickInside(EXAMPLE, link);
    await t.shows("[data-testid=open-link]");
    await page.press(ESCAPE);
    await t.gone("[data-testid=open-link]");
    assert.equal(t.outside().length, before);
  });
  await report.check("another kind of link does nothing, and one within the page scrolls", async () => {
    const before = t.outside().length;
    await t.clickInside(EXAMPLE, "#page a[href^=mailto]");
    await t.clickInside(EXAMPLE, "#page a[href^='#']");
    await t.wait(500);
    assert.deepEqual([await prompts(), t.outside().length], [0, before]);
    assert.equal(await t.inside(EXAMPLE, "1"), 1);
  });
  await report.check("open goes there, and does nothing from a hidden page", async () => {
    await press("open");
    await page.waitFor(`location.pathname.startsWith("/ledger")`);
    await t.click(".nav-rail a", "Compass");
    await page.waitFor(`location.pathname.startsWith("/compass")`);
    await script("open");
    await says("open: not_shown");
    assert.match(await page.evaluate("location.pathname"), /^\/compass/);
  });

  const hostile = await t.install(t.folder("hostile"), { listener: t.listener.url });
  await visit("Hostile", HOSTILE);
  await t.until("the attacks", () => t.inside(HOSTILE, "document.body.dataset.done === '1'"));
  // Chrome gives its frames a process of their own here, which the hostile case doesn't.
  await report.check("in a process of its own it gets no further, but for WebRTC, which only the app's web views turn off", async () => {
    const out = (await t.printed(hostile)).filter(({ got }) => got).map(({ attack }) => attack);
    assert.deepEqual(out.filter((attack) => !attack.startsWith("WebRTC")), []);
  });
  await report.check("after a real click, its faked ones reach one prompt and no further", async () => {
    const before = t.outside().length;
    await t.clickInside(HOSTILE, "h1");
    await t.inside(HOSTILE, `fakeClicks("${t.listener.url}/faked")`);
    await t.shows("[data-testid=open-link-address]", `${t.listener.url}/faked?data=0`);
    await t.wait(1500);
    assert.deepEqual([await prompts(), await page.evaluate(`document.querySelectorAll(".modal-backdrop").length`), t.outside().length], [1, 1, before]);
    await page.press(ESCAPE);
    await t.gone("[data-testid=open-link]");
    assert.deepEqual([await prompts(), t.outside().length], [0, before]);
  });

  await report.check("nor does a real click let it open another kind of address, a window or anything else", async () => {
    const windows = async () => (await page.call("Target.getTargets")).targetInfos.filter(({ type }) => type === "page").length;
    const before = { windows: await windows(), outside: t.outside().length };
    await t.clickInside(HOSTILE, "h1");
    assert.equal(await t.inside(HOSTILE, "navigator.userActivation.isActive"), true);
    await t.inside(HOSTILE, "fakeOddClicks()");
    assert.equal(await t.inside(HOSTILE, `leaveWithAClick("${t.listener.url}/with-a-click")`), "");
    await t.wait(500);
    assert.deepEqual([await prompts(), t.outside().length], [0, before.outside]);
    assert.deepEqual(t.listener.hits.filter(([, path]) => path === "/with-a-click"), []);
    assert.equal(await windows(), before.windows);
    assert.match(await page.evaluate("location.pathname"), /^\/extension\//);
  });
  await report.check("once hidden, its links do nothing, a real click just before or not", async () => {
    const before = t.outside().length;
    await t.clickInside(HOSTILE, "h1");
    await t.click(".nav-rail a", "Compass");
    await page.waitFor(`location.pathname.startsWith("/compass")`);
    await t.inside(HOSTILE, `fakeClicks("${t.listener.url}/hidden")`);
    await t.wait(1000);
    assert.deepEqual([await prompts(), t.outside().length], [0, before]);
  });
  await report.check("a web address is no target for ui.open", async () => {
    await visit("Example", EXAMPLE);
    for (const target of [{ type: "url", url: "https://example.com" }, { type: "pair", id: "https://example.com" }, "https://example.com"]) {
      assert.equal(await t.inside(EXAMPLE, `marasi.ui.open(${JSON.stringify(target)}).then(() => "it opened", (err) => err.code)`), "invalid_argument");
    }
  });

  const sender = { id: "tfkr/sender", name: "Sender", version: "1.0.0", permissions: ["network"], min_api_level: 1, clients: { "marasi-app": { ui: "assets/index.html", sdk: 1 } } };
  await t.install(t.folder("sender", { "manifest.json": JSON.stringify(sender), "assets/index.html": `<title>Sender</title><a href="https://example.com/a;b?c=$d">Go</a>` }));
  await report.check("with network, a clicked link opens at once, as it was written", async () => {
    await visit("Sender", "Sender");
    await t.clickInside("Sender", "a");
    await t.until("the browser", () => last().what === "https://example.com/a;b?c=$d");
    assert.equal(await prompts(), 0);
  });
  // Last: headless Chrome delivers nothing more to a nested frame after a key.
  await report.check("a key press counts as well", async () => {
    await visit("Example", EXAMPLE);
    // The click gives the frame the focus. It has to be over before the key.
    await t.clickInside(EXAMPLE, "h1");
    await t.wait(5500);
    await script("copy");
    await says("copy: needs_click");
    await page.press({ key: "a", code: "KeyA", keyCode: 65 });
    await script("copy");
    await says("copy: null");
  });
}

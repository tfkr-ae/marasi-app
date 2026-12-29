// A version from the real `marasi extension push --watch` reloads the
// interface without asking, and never counts as approved.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const TITLE = "Watched";
const ASK = "[data-testid=approve-interface]";
const BADGE = "[data-testid=development-badge]";

const manifest = (permissions, more) => JSON.stringify({ id: "tfkr/watched", name: TITLE, version: "1.0.0", permissions, min_api_level: 1, clients: { "marasi-app": { ui: "assets/index.html", sdk: 1, ...more } } });
const html = (text) => `<title>${TITLE}</title><p>${text}</p><script>const kept = marasi.store("kept", 0, { persist: true });</script>`;

export default async function (t, report) {
  const { page } = t;
  const step = async (name, run) => {
    let failed = null;
    await report.check(name, () => run().catch((err) => Promise.reject((failed = err))));
    if (failed) throw new Error(`"${name}" failed`);
  };
  const folder = t.folder("watched", { "manifest.json": manifest(["traffic:read"]), "assets/index.html": html("one") });
  const save = (file, text) => fs.writeFileSync(path.join(folder, file), text);
  const text = () => t.inside(TITLE, "document.querySelector('p').textContent");
  const runs = (wanted) => t.until(`"${wanted}" to run`, async () => (await text()) === wanted);
  const asks = async () => {
    await t.shows(ASK, `Approve ${TITLE}'s interface?`);
    assert.equal(await text(), null);
  };
  const approve = () => t.click(`${ASK} button`, "Approve and open");
  const approvals = () => fs.readFileSync(t.config, "utf8").split("html: sha256:").length - 1;
  // Whether the question showed at any time since.
  const watchForAsking = () => page.evaluate(`(() => { window.asked = false; window.askedBy?.disconnect(); window.askedBy = new MutationObserver(() => (window.asked ||= Boolean(document.querySelector("${ASK}")))); window.askedBy.observe(document.body, { childList: true, subtree: true }); })()`);
  const openIt = () => t.click("[data-testid=interface-tile]", TITLE);
  const manage = () => t.click(".nav-rail a", "Extensions");

  let watch = t.watch(folder);
  await step("the first Open asks, and the page says Development", async () => {
    await t.shows("[data-testid=interface-tile]", TITLE);
    await manage();
    await t.shows(BADGE, "Development");
    await openIt();
    await asks();
    await approve();
    await runs("one");
    assert.equal(approvals(), 1);
  });
  await step("each save reloads it in place without asking, with its persisted store", async () => {
    await watchForAsking();
    const at = await page.evaluate("location.href");
    for (const [i, next] of ["two", "three"].entries()) {
      await t.inside(TITLE, `kept.ready.then(() => kept.set(${i + 1}))`);
      save("assets/index.html", html(next));
      await runs(next);
      assert.equal(await t.inside(TITLE, "kept.ready.then(() => { let v; kept.subscribe((now) => (v = now))(); return v; })"), i + 1);
    }
    assert.deepEqual([await page.evaluate("window.asked"), await page.evaluate("location.href"), approvals()], [false, at, 1]);
  });
  await step("a save that adds a permission asks, and marks it", async () => {
    save("manifest.json", manifest(["network", "traffic:read"]));
    await asks();
    await t.shows(`${ASK} li`, "New");
    await approve();
    await runs("three");
    assert.equal(approvals(), 2);
    save("assets/index.html", html("four"));
    await runs("four");
  });
  await step("a normal push of the same version clears the mark, and what ran only as a watched one asks", async () => {
    await watch.stop();
    await t.marasi("extension", "push", folder);
    await asks();
    assert.equal(approvals(), 2);
    await manage();
    await t.shows("[data-testid=extension-header]", TITLE);
    await t.gone(BADGE);
  });
  await step("watching it again runs it, without loading one that is approved again", async () => {
    await openIt();
    watch = t.watch(folder);
    await runs("four");
    save("assets/index.html", html("three"));
    await runs("three");
    await t.inside(TITLE, "(window.same = true)");
    await watch.stop();
    await t.marasi("extension", "push", folder);
    await manage();
    await t.gone(BADGE);
    assert.equal(await t.inside(TITLE, "window.same"), true);
  });
  await step("a normal update to a version that was only watched asks", async () => {
    await openIt();
    save("assets/index.html", html("two"));
    await t.marasi("extension", "push", folder);
    await t.marasi("extension", "approve", "tfkr/watched");
    await asks();
    assert.equal(approvals(), 2);
  });
  await step("a save that only asks to start with the project doesn't make it start", async () => {
    await approve();
    await runs("two");
    watch = t.watch(folder);
    save("manifest.json", manifest(["network", "traffic:read"], { background: true }));
    save("assets/index.html", html("five"));
    await runs("five");
    await t.proven();
    await page.evaluate("(window.before = true)");
    await page.call("Page.reload");
    await page.waitFor(`!window.before && document.querySelector("[data-testid=interface-page]")`);
    await t.wait(1500);
    assert.equal(await page.evaluate("document.querySelectorAll('[data-testid=interface-frame]').length"), 0);
    // Another save doesn't either.
    save("assets/index.html", html("six"));
    await t.wait(3000);
    assert.equal(await text(), null);
    await openIt();
    await runs("six");
    assert.equal(approvals(), 3);
    await watch.stop();
  });
}

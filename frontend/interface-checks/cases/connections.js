// Switching connections while viewing a rig interface page: follows the same
// rig package to its installation on the new connection without flashing
// "Rig is gone", shows honest status when disabled, and shows "Rig is gone"
// only when genuinely absent (and recovers if switched back).
import assert from "node:assert/strict";

const EXAMPLE = "Interface Example";
const ONLY_LOCAL = "Only Local";

export default async function (t, report) {
  const { page } = t;
  const step = async (name, run) => {
    let failed = null;
    await report.check(name, () => run().catch((err) => Promise.reject((failed = err))));
    if (failed) throw new Error(`"${name}" failed`);
  };

  const type = (selector, value) =>
    page.evaluate(
      `{ const e = document.querySelector(${JSON.stringify(selector)}); e.value = ${JSON.stringify(value)}; e.dispatchEvent(new Event("input", { bubbles: true })); }`,
    );

  const switchConnection = async (name) => {
    await t.click("[data-testid=connection-tile]");
    await t.shows("[data-testid=connections-modal]");
    await t.click("[data-testid=connection-item]", name);
    await t.click("[data-testid=connection-switch]");
    await t.until(`connected to ${name}`, () =>
      page.evaluate(`document.querySelector("[data-testid=connection-status]")?.textContent?.includes("Connected") && !document.querySelector("[data-testid=connection-switch]")`),
    );
    await page.press({ key: "Escape", code: "Escape", keyCode: 27 });
    await t.gone("[data-testid=connections-modal]");
  };

  const ready = () => t.until("the example", () => t.inside(EXAMPLE, "'ready' in document.querySelector('#own').dataset"));
  const notes = () => t.inside(EXAMPLE, "[...document.querySelectorAll('#own li')].map((e) => e.textContent).sort().join()");
  const addNote = (text) =>
    t.inside(EXAMPLE, `(document.querySelector("#own input").value = ${JSON.stringify(text)}, document.querySelector("#own [data-do=add]").click())`);

  const exampleFolder = t.folder("example");
  const onlyLocalFolder = t.folder("only-local", {
    "manifest.json": JSON.stringify({
      id: "tfkr/only-local",
      name: ONLY_LOCAL,
      version: "1.0.0",
      permissions: [],
      min_api_level: 1,
      clients: { "marasi-app": { ui: "assets/index.html", sdk: 1 } },
    }),
    "assets/index.html": `<title>${ONLY_LOCAL}</title><p id="marker">only-local-ok</p>`,
  });

  let peerStarted = false;
  try {
    const idLocal = await t.install(exampleFolder);
    const idOnlyLocal = await t.install(onlyLocalFolder);

    // Add a second local connection ("peer"), switch to it so the app starts
    // the instance, install the same example rig there (getting a distinct
    // installation UUID), then switch back to Local.
    await t.click("[data-testid=connection-tile]");
    await t.shows("[data-testid=connections-modal]");
    await t.click("[data-testid=add-connection-item]");
    await t.shows("[data-testid=add-local-instance]");
    await type("[data-testid=add-local-instance]", "peer");
    await t.click("[data-testid=add-local-submit]");
    await t.shows("[data-testid=connection-switch]");
    await t.click("[data-testid=connection-switch]");
    peerStarted = true;
    await t.until("peer connected", () =>
      page.evaluate(`document.querySelector("[data-testid=connection-status]")?.textContent?.includes("Connected") && !document.querySelector("[data-testid=connection-switch]")`),
    );
    await page.press({ key: "Escape", code: "Escape", keyCode: 27 });
    await t.gone("[data-testid=connections-modal]");

    const { id: idPeer } = JSON.parse(await t.marasi("--instance", "peer", "rig", "push", exampleFolder, "--json"));
    await t.marasi("--instance", "peer", "rig", "approve", idPeer);
    assert.notEqual(idLocal, idPeer, "expected distinct installation UUIDs across connections");

    // Seed distinct notes on peer, then switch to Local and seed Local's notes.
    await t.shows("[data-testid=interface-tile]", "Example");
    await t.click("[data-testid=interface-tile]", "Example");
    await ready();
    await addNote("from-peer");
    await t.until("peer note", async () => (await notes()) === "from-peer");

    await t.click(".nav-rail a", "Ledger");
    await switchConnection("Local");
    await t.shows("[data-testid=interface-tile]", "Example");
    await t.click("[data-testid=interface-tile]", "Example");
    await ready();
    await addNote("from-local");
    await t.until("local note", async () => (await notes()) === "from-local");

    await step("switching connections seamlessly follows the same rig package to its new UUID without showing Rig is gone", async () => {
      assert.equal(await page.evaluate("location.pathname"), `/extension/${idLocal}`);
      // Watch the DOM for any flash of "Rig is gone" during the switch.
      await page.evaluate(`(() => {
        window.__sawRigGone = false;
        window.__goneObserver?.disconnect();
        const check = () => {
          const el = document.querySelector("[data-testid=interface-missing]");
          if (el && el.textContent.includes("Rig is gone")) window.__sawRigGone = true;
        };
        check();
        window.__goneObserver = new MutationObserver(check);
        window.__goneObserver.observe(document.body, { subtree: true, childList: true, characterData: true });
      })()`);

      await switchConnection("peer");
      await t.until("redirected to peer rig", async () => (await page.evaluate("location.pathname")) === `/extension/${idPeer}`);
      await ready();
      await t.until("peer note shown", async () => (await notes()) === "from-peer");
      assert.equal(await page.evaluate("window.__sawRigGone"), false, "flashed 'Rig is gone' during switch");

      // Switch back to Local and confirm it follows back to idLocal.
      await switchConnection("Local");
      await t.until("redirected back to local rig", async () => (await page.evaluate("location.pathname")) === `/extension/${idLocal}`);
      await ready();
      await t.until("local note shown", async () => (await notes()) === "from-local");
      assert.equal(await page.evaluate("window.__sawRigGone"), false, "flashed 'Rig is gone' switching back");
      await page.evaluate("window.__goneObserver?.disconnect()");
    });

    await step("switching to a connection where the same rig is disabled shows Off instead of Rig is gone", async () => {
      await t.marasi("--instance", "peer", "rig", "disable", idPeer);
      await switchConnection("peer");
      await t.until("redirected to disabled peer rig", async () => (await page.evaluate("location.pathname")) === `/extension/${idPeer}`);
      await t.shows("[data-testid=interface-missing]", "Interface Example: Off");
      await t.marasi("--instance", "peer", "rig", "enable", idPeer);
      await ready();
    });

    await step("switching to a connection without the rig shows Rig is gone, and switching back reopens it", async () => {
      await switchConnection("Local");
      await t.click("[data-testid=interface-tile]", ONLY_LOCAL);
      await t.until("only-local ready", () => t.inside(ONLY_LOCAL, "document.querySelector('#marker')?.textContent === 'only-local-ok'"));
      assert.equal(await page.evaluate("location.pathname"), `/extension/${idOnlyLocal}`);

      await switchConnection("peer");
      await t.shows("[data-testid=interface-missing]", "Rig is gone");
      assert.equal(await t.inside(ONLY_LOCAL, "1"), null);

      await switchConnection("Local");
      await t.until("only-local reopened", () => t.inside(ONLY_LOCAL, "document.querySelector('#marker')?.textContent === 'only-local-ok'"));
      await t.gone("[data-testid=interface-missing]");
    });
  } finally {
    if (peerStarted) await t.marasi("--instance", "peer", "service", "stop").catch(() => {});
  }
}

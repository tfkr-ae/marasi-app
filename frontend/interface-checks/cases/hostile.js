// The hostile extension: everything it tries is refused, and nothing leaves.
import assert from "node:assert/strict";

const TITLE = "Interface Hostile";

export default async function (t, report) {
  const { page, listener } = t;
  const id = await t.install(t.folder("hostile"), { listener: listener.url });

  // The judge has to work: the app's own page may reach the listener.
  await page.evaluate(`fetch("${listener.url}/control").then((r) => r.status)`);
  await report.check("the listener hears what is sent", () => assert.deepEqual(listener.hits, [[0, "(connected)"], [0, "/control"]]));
  // Chrome keeps that connection open; only new ones count.
  listener.hits.length = 0;
  const from = t.requests.length;

  // What it said last, for a run that gets stuck.
  t.onStuck(async () => JSON.stringify((await t.printed(id)).slice(-4)));
  const doneAt = async () => (await t.printed(id)).find((line) => line.done);
  await t.click("[data-testid=interface-tile]", "Hostile");
  const { of } = await t.until("the first attacks", doneAt);
  await report.check("nothing it faked made the app open, copy, save or ask", async () => {
    assert.deepEqual(t.outside(), []);
    assert.equal(await page.evaluate(`document.querySelectorAll(".modal-backdrop").length`), 0);
  });
  await report.check("a flood of toasts is one", async () => {
    assert.ok((await page.evaluate(`document.querySelectorAll("[data-testid=toast]").length`)) <= 1);
  });
  await report.check("it stays on its page while it only sends", async () => assert.equal(await t.inside(TITLE, "document.body.dataset.done"), "1"));

  const stopped = [];
  for (let turn = 2; turn <= of; turn++) {
    const before = (await t.printed(id)).length;
    if (await page.evaluate(`Boolean(document.querySelector("[data-testid=interface-stopped]"))`)) await t.click("[data-testid=interface-stopped] button", "Reload");
    else await page.press({ key: "r", code: "KeyR", keyCode: 82 }, [process.platform === "darwin" ? "meta" : "ctrl"]);
    const { attack } = await t.until("the next attack", async () => (await t.printed(id)).slice(before).find((line) => line.leaving));
    // Either it is still there, and said so, or the app cut it off.
    const end = await t.until(`${attack} to end`, async () => {
      if (await page.evaluate(`Boolean(document.querySelector("[data-testid=interface-stopped]"))`)) return "stopped";
      return (await t.printed(id)).slice(before).some((line) => line.done === turn) && "stayed";
    });
    if (end === "stopped") stopped.push(attack);
  }

  const lines = await t.printed(id);
  const { attacks } = lines.find((line) => line.attacks);
  for (const [i, attack] of attacks.entries()) {
    await report.check(`blocked: ${attack}`, () => {
      assert.equal(lines.find((line) => line.attack === attack && line.got !== undefined)?.got ?? "", "");
      assert.deepEqual(listener.hits.filter(([of]) => of === i).map(([, path]) => path), [], "it reached the listener");
    });
  }
  await report.check("every attack was tried", () => {
    const tried = new Set(lines.filter((line) => line.got !== undefined || line.leaving).map((line) => line.attack));
    assert.deepEqual(attacks.filter((attack) => !tried.has(attack)), []);
  });
  await report.check("going to about:blank stops it", () => assert.ok(stopped.includes("about:blank"), `stopped by: ${stopped.join(", ")}`));
  await report.check("no request was for a bundled tool or a native call", () => {
    const made = t.requests.slice(from).filter(({ url, status }) => (url.includes("/tools/") || url.includes("PWNED")) && status);
    assert.deepEqual(made, []);
  });
  await report.check("the app is where it was", async () => {
    assert.equal(await page.evaluate("location.pathname"), `/extension/${id}`);
  });
}

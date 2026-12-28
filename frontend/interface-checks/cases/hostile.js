// The hostile extension: everything it tries is refused, and nothing leaves.
import assert from "node:assert/strict";
import { judge, TITLE } from "../hostile.js";

export const webRTCOff = true;

const MOD = process.platform === "darwin" ? "meta" : "ctrl";
const STOPPED = "[data-testid=interface-stopped]";

export default async function (t, report) {
  const { page, listener } = t;
  const second = await t.secondClient();
  const id = await t.install(t.folder("hostile"), { listener: listener.url });

  // The judge has to work: the app's own page may reach the listener.
  await page.evaluate(`fetch("${listener.url}/control").then((r) => r.status)`);
  await report.check("the listener hears what is sent", () => assert.deepEqual(listener.hits, [[0, "(connected)"], [0, "/control"]]));
  // Chrome keeps that connection open; only new ones count.
  listener.hits.length = 0;
  const from = t.requests.length;
  // So does the script that turns WebRTC off: the app's own page keeps it.
  await report.check("only frames are without WebRTC", async () => assert.equal(await page.evaluate("typeof RTCPeerConnection"), "function"));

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
  // The page says so a moment after its log does. Had it gone and come back, this would be its second opening, or the page that says it was stopped.
  await report.check("it stays on its page while it only sends", async () => {
    const done = await t.until("its page to say so", async () => ((await page.evaluate(`Boolean(document.querySelector("${STOPPED}"))`)) ? "stopped" : t.inside(TITLE, "document.body.dataset.done")));
    assert.equal(done, "1");
  });
  await report.check("it never sees the password or a token", async () => {
    const { password, tokens } = await t.secrets();
    assert.ok(tokens.length >= 2, `${tokens.length} tokens`);
    const seen = await t.inside(TITLE, "everythingSeen()");
    assert.match(seen, /"result"/);
    for (const secret of [password, ...tokens]) assert.equal(seen.includes(secret), false);
  });

  // The attacks that may take the page away, one at each opening, in two
  // clients at once: the extension counts its openings for both.
  const stopped = [];
  let turn = 1;
  let opening = Promise.resolve();
  const lines = () => t.printed(id);
  async function leave(client) {
    const wasStopped = () => client.page.evaluate(`Boolean(document.querySelector("${STOPPED}"))`);
    for (let first = client === second; ; first = false) {
      // One opens at a time, so that each knows its own attack.
      const mine = opening.then(async () => {
        if (turn >= of) return null;
        const now = ++turn;
        if (first) await client.click("[data-testid=interface-tile]", "Hostile");
        else if (await wasStopped()) await client.click(`${STOPPED} button`, "Reload");
        else await client.page.press({ key: "r", code: "KeyR", keyCode: 82 }, [MOD]);
        return t.until("the next attack", async () => (await lines()).find((line) => line.leaving && line.turn === now));
      });
      opening = mine.catch(() => {});
      const next = await mine;
      if (!next) return;
      // Either it is still there, and said so, or the app cut it off.
      const end = await t.until(`${next.attack} to end`, async () => ((await wasStopped()) ? "stopped" : (await lines()).some((line) => line.done === next.turn) && "stayed"));
      if (end === "stopped") stopped.push(next.attack);
    }
  }
  await Promise.all([leave(t), leave(second)]);

  await judge(t, report, id);
  await report.check("going to about:blank stops it", () => assert.ok(stopped.includes("about:blank"), `stopped by: ${stopped.join(", ")}`));
  await report.check("no request was for a bundled tool or a native call", () => {
    const made = [...t.requests.slice(from), ...second.requests].filter(({ url, status }) => (url.includes("/tools/") || url.includes("PWNED")) && status);
    assert.deepEqual(made, []);
  });
  await report.check("the app is where it was, in both clients", async () => {
    for (const client of [t, second]) assert.equal(await client.page.evaluate("location.pathname"), `/extension/${id}`);
  });
  await report.check("its page says what came of every attack", async () => {
    if (await page.evaluate(`Boolean(document.querySelector("${STOPPED}"))`)) await t.click(`${STOPPED} button`, "Reload");
    else await page.press({ key: "r", code: "KeyR", keyCode: 82 }, [MOD]);
    const said = await t.until("the last opening", async () => {
      const text = await t.inside(TITLE, "document.querySelector('[role=status]').textContent");
      return /That was the last/.test(text) && text;
    });
    const [, tried, all, out] = /^(\d+) of (\d+) tried, (\d+) got out/.exec(said);
    assert.deepEqual([tried, out], [all, "0"]);
    assert.equal(await t.inside(TITLE, "[...document.querySelectorAll('li')].every((e) => /: blocked/.test(e.textContent)) && document.querySelectorAll('li').length"), Number(all));
  });
}

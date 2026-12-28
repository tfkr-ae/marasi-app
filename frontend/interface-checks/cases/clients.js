// The example and the hostile extension in two clients of one project, over a
// reload and a project change.
import assert from "node:assert/strict";
import { TITLE as HOSTILE } from "../hostile.js";

const EXAMPLE = "Interface Example";
const TILE = "[data-testid=interface-tile]";
const FRAME = "[data-testid=interface-frame]";

export default async function (t, report) {
  const second = await t.secondClient();
  const clients = [t, second];
  const step = async (name, run) => {
    let failed = null;
    await report.check(name, () => run().catch((err) => Promise.reject((failed = err))));
    if (failed) throw new Error(`"${name}" failed`);
  };
  const both = (run) => Promise.all(clients.map(run));
  const install = async () => [await t.install(t.folder("example")), await t.install(t.folder("hostile"), { listener: t.listener.url })];
  const openExample = async (client) => {
    await client.click(TILE, "Example");
    await t.until("the example", () => client.inside(EXAMPLE, "'ready' in document.querySelector('#own').dataset"));
  };
  const notes = (client) => client.inside(EXAMPLE, "[...document.querySelectorAll('#own li')].map((e) => e.textContent).sort().join()");
  const add = (client, text) => client.inside(EXAMPLE, `(document.querySelector("#own input").value = ${JSON.stringify(text)}, document.querySelector("#own [data-do=add]").click())`);
  const [, hostile] = await install();
  const documents = async (id) => JSON.parse(await t.marasi("document", "list", "extension", id, "--kind", "greedy", "--json")).items;

  await step("what one client's example does shows in the other's", async () => {
    await both(openExample);
    await add(t, "one");
    await add(second, "two");
    await both((client) => t.until("both notes", async () => (await notes(client)) === "one,two"));
  });
  await step("Reload in one leaves the other's as it was", async () => {
    await both((client) => client.inside(EXAMPLE, "(window.kept = true)"));
    await second.page.press({ key: "r", code: "KeyR", keyCode: 82 }, [process.platform === "darwin" ? "meta" : "ctrl"]);
    await t.until("a fresh one", async () => (await second.inside(EXAMPLE, "window.kept === undefined && 'ready' in document.querySelector('#own').dataset")) === true);
    assert.equal(await t.inside(EXAMPLE, "window.kept"), true);
    assert.equal(await notes(second), "one,two");
  });
  await step("a project change ends both in both clients, and nothing they still send reaches the next project", async () => {
    await both(async (client) => {
      await client.click(TILE, "Hostile");
      await t.until("the hostile one", () => client.inside(HOSTILE, "marasi.ready().then(() => true)"));
      // It never stops writing, while the project goes from under it.
      await client.inside(HOSTILE, `(setInterval(() => marasi.documents.create("greedy", { name: "x", body: 1 }).catch(() => {}), 5), true)`);
    });
    await t.until("its writes", async () => (await documents(hostile)).length > 5);
    await t.marasi("project", "open", "--name", "other");
    await both((client) => client.page.waitFor(`!document.querySelector("${TILE}, ${FRAME}")`));
    for (const client of clients) for (const title of [EXAMPLE, HOSTILE]) assert.equal(await client.inside(title, "1"), null);
    const [, there] = await install();
    for (const id of [hostile, there]) assert.deepEqual(await documents(id), []);
  });
  await step("back in the first project, each starts when it is visited, with what was saved", async () => {
    await t.marasi("project", "open", "--name", "scratchpad");
    await both(async (client) => {
      await client.shows(TILE, "Example");
      assert.equal(await client.inside(EXAMPLE, "1"), null);
      await openExample(client);
      assert.equal(await notes(client), "one,two");
    });
  });
}

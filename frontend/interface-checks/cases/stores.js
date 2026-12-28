// marasi.store in the app: in a Svelte interface and in plain JavaScript, over
// closing the interface and the project, and with a second client.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { build } from "vite";
import { launchChrome } from "../../tool-checks/chrome.js";

const PLAIN = "Plain Stores";
const SVELTE = "Svelte Stores";

const manifest = (id, name, version = "1.0.0") => JSON.stringify({ id: `tfkr/${id}`, name, version, permissions: [], min_api_level: 1, clients: { "marasi-app": { ui: "assets/index.html", sdk: 1 } } });
const plain = (version) => ({
  "manifest.json": manifest("plain-stores", PLAIN, version),
  // Lua can write a store's Document, which the SDK's `documents` can't.
  "routes.lua": `
    return { put = { handler = function(input)
      local docs = marasi:documents()
      for _, doc in ipairs(docs:list("marasi.store").items) do
        if doc.name == input.name then return docs:update(doc.id, { body = input.body }) end
      end
      return docs:create("marasi.store", { name = input.name, body = input.body })
    end } }`,
  "assets/index.html": `<!doctype html><title>${PLAIN}</title><script>
    const count = marasi.store("count", { n: 0 }, { persist: true });
    count.subscribe(({ n }) => (window.n = n));
  </script>`,
});

async function svelteInterface() {
  const { output } = await build({
    configFile: false,
    root: fileURLToPath(new URL("../..", import.meta.url)),
    logLevel: "error",
    plugins: [svelte({ configFile: false, compilerOptions: { css: "injected" } })],
    build: { write: false, rollupOptions: { input: fileURLToPath(new URL("../svelte/main.js", import.meta.url)), output: { format: "iife" } } },
  });
  return { "manifest.json": manifest("svelte-stores", SVELTE), "assets/index.html": `<!doctype html><title>${SVELTE}</title><body><script>${output[0].code.replaceAll("</script", "<\\/script")}</script>` };
}

export default async function (t, report) {
  const { page } = t;
  const step = async (name, run) => {
    let failed = null;
    await report.check(name, () => run().catch((err) => Promise.reject((failed = err))));
    if (failed) throw new Error(`"${name}" failed`);
  };
  const saved = async (id, name) => {
    const { items } = JSON.parse(await t.marasi("document", "list", "extension", id, "--kind", "marasi.store", "--include-body", "--json"));
    return items.filter((doc) => doc.name === name).map(({ body }) => body);
  };
  const n = () => t.inside(PLAIN, "count.ready.then(() => window.n)");
  const openPlain = async () => {
    await t.click("[data-testid=interface-tile]", "Plain");
    await t.until("the interface", async () => (await n()) !== null);
  };
  const reload = () => page.press({ key: "r", code: "KeyR", keyCode: 82 }, [process.platform === "darwin" ? "meta" : "ctrl"]);

  const id = await t.install(t.folder("plain", plain()));
  const svelteId = await t.install(t.folder("svelte", await svelteInterface()));

  await step("Svelte's $ reads, sets and binds a store", async () => {
    await t.click("[data-testid=interface-tile]", "Svelte");
    await t.until("the component", async () => (await t.inside(SVELTE, "document.querySelector('#tab')?.textContent")) === "one");
    await t.inside(SVELTE, `(() => {
      const input = document.querySelector("input");
      input.value = "first";
      input.dispatchEvent(new Event("input"));
      const select = document.querySelector("select");
      select.value = "two";
      select.dispatchEvent(new Event("change"));
    })()`);
    await t.inside(SVELTE, "document.querySelector('button').click()");
    await t.until("what it shows", async () => (await t.inside(SVELTE, "[...document.querySelectorAll('p')].map((p) => p.textContent).join('|')")) === "two|first|");
    assert.equal(await t.inside(SVELTE, "document.querySelector('input').value"), "");
    await t.until("the Document", async () => JSON.stringify(await saved(svelteId, "view")) === JSON.stringify([{ tab: "two", notes: ["first"] }]));
    assert.deepEqual(await saved(svelteId, "draft"), [], "one without persist isn't saved");
  });

  await step("changes in plain JavaScript are saved in groups", async () => {
    await openPlain();
    const from = t.requests.length;
    await t.inside(PLAIN, `(async () => { for (let i = 1; i <= 60; i++) { count.set({ n: i }); await new Promise((r) => setTimeout(r, 15)); } })()`);
    await t.until("the last one", async () => (await saved(id, "count"))[0]?.n === 60);
    const writes = t.requests.slice(from).filter(({ url, status }) => url.includes(`/documents/extension/${id}`) && status).length;
    // Each may bring reads of the same Documents by the Extensions page's store.
    assert.ok(writes < 40, `${writes} requests for 60 changes`);
  });
  await step("Reload keeps a change made just before it", async () => {
    await t.inside(PLAIN, "(window.old = true, count.set({ n: 70 }), new Promise((r) => setTimeout(() => (count.set({ n: 71 }), r()), 30)))");
    await reload();
    await t.until("a fresh one", async () => (await t.inside(PLAIN, "window.old === undefined")) === true);
    assert.equal(await n(), 71);
  });
  await step("so does a new version that takes its place", async () => {
    const newer = t.folder("plain", plain("1.0.1"));
    await t.inside(PLAIN, "(window.old = true, window.timer = setInterval(() => count.update(({ n }) => ({ n: n + 1 })), 20))");
    // Its last change, kept outside it.
    let last = 0;
    let watching = true;
    const watch = (async () => {
      while (watching) last = Math.max(last, (await t.inside(PLAIN, "window.old && window.n")) || 0);
    })();
    await t.until("some changes", () => last > 75);
    await t.install(newer);
    await t.until("the new version", async () => (await t.inside(PLAIN, "window.old === undefined")) === true);
    watching = false;
    await watch;
    const kept = await n();
    assert.ok(kept >= last, `it had got to ${last}, and ${kept} was kept`);
  });

  await step("a value over the limit is refused, and kept", async () => {
    const before = await saved(id, "count");
    const said = await t.inside(PLAIN, `(async () => {
      let error;
      count.error.subscribe((e) => (error = e));
      count.set({ n: 80, text: "x".repeat(6 << 20) });
      for (let i = 0; i < 200 && !error; i++) await new Promise((r) => setTimeout(r, 25));
      return [error?.code, error?.message, window.n];
    })()`);
    assert.equal(said[0], "document_too_large");
    assert.match(said[1], /exceeds maximum size/);
    assert.equal(said[2], 80);
    assert.deepEqual(await saved(id, "count"), before);
    await t.inside(PLAIN, "count.set({ n: 81 })");
    await t.until("the next one", async () => (await t.inside(PLAIN, "(() => { let e; count.error.subscribe((v) => (e = v))(); return e === null; })()")) && (await saved(id, "count"))[0].n === 81);
  });

  await step("the app saves the last change before it opens another project, and the value is there again after", async () => {
    await t.marasi("project", "open", "--name", "other");
    await page.waitFor(`!document.querySelector("[data-testid=interface-tile]")`, { timeoutMs: 20000 });
    await t.marasi("project", "open", "--name", "scratchpad");
    await openPlain();
    assert.equal(await n(), 81);
    // Now from the app itself, with a change that would wait for the next write.
    await page.press({ key: "o", code: "KeyO", keyCode: 79 }, [process.platform === "darwin" ? "meta" : "ctrl", "alt"]);
    await t.shows("[role=dialog], [data-testid=project-row], .modal", "other");
    await t.inside(PLAIN, "(count.set({ n: 90 }), new Promise((r) => setTimeout(() => (count.set({ n: 91 }), r()), 30)))");
    const from = t.requests.length;
    await page.evaluate(`(() => { const row = [...document.querySelectorAll("tr, [data-testid=project-row]")].find((e) => e.textContent.includes("other") && e.getClientRects().length); row.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })); })()`);
    await page.waitFor(`!document.querySelector("[data-testid=interface-tile]")`, { timeoutMs: 20000 });
    const asked = t.requests.slice(from).map(({ url }) => new URL(url).pathname);
    const opened = asked.indexOf("/project/open");
    assert.ok(opened > 0 && asked.slice(0, opened).some((path) => path.startsWith(`/documents/extension/${id}/`)), `it asked ${asked.slice(0, 6).join(", ")}`);
    await t.marasi("project", "open", "--name", "scratchpad");
    await openPlain();
    assert.equal(await n(), 91);
  });

  const other = await launchChrome();
  try {
    const there = async (expression) => (await other.page.evaluateInFrames(`window.marasi && document.title === ${JSON.stringify(PLAIN)} ? Promise.resolve(${expression}).then((v) => ({ v: v ?? null })) : undefined`))[0]?.v ?? null;
    await step("a second client has the value, and each sees the other's changes", async () => {
      await other.page.goto(t.url);
      await other.page.waitFor(`document.querySelector("[data-testid=interface-tile]")`, { timeoutMs: 30000 });
      const { x, y } = await other.page.evaluate(`(() => { const r = [...document.querySelectorAll("[data-testid=interface-tile]")].find((e) => e.textContent.includes("Plain")).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
      await other.page.click(x, y);
      await t.until("the second one", async () => (await there("count.ready.then(() => window.n)")) === 91);
      await t.inside(PLAIN, "count.set({ n: 100 })");
      await t.until("the first one's change", async () => (await there("window.n")) === 100);
      await there("count.set({ n: 101 })");
      await t.until("the second one's change", async () => (await t.inside(PLAIN, "window.n")) === 101);
    });
    await step("when both change it at once, both end with what was saved last", async () => {
      const many = (from) => `(async () => { for (let i = 0; i < 40; i++) { count.set({ n: ${from} + i }); await new Promise((r) => setTimeout(r, 20)); } })()`;
      await Promise.all([t.inside(PLAIN, many(1000)), there(many(2000))]);
      await t.until("the same value", async () => {
        const [last] = await saved(id, "count");
        const all = [last.n, await t.inside(PLAIN, "window.n"), await there("window.n")];
        return [1039, 2039].includes(all[0]) && new Set(all).size === 1;
      });
      assert.equal((await saved(id, "count")).length, 1);
    });
    await step("what Lua writes shows in both, and nothing else stops them", async () => {
      await t.marasi("extension", "call", id, "put", "--input", JSON.stringify({ name: "count", body: { n: 7 } }));
      await t.until("both", async () => (await t.inside(PLAIN, "window.n")) === 7 && (await there("window.n")) === 7);
      // Not what it expects: its own subscriber fails, the store goes on.
      await t.marasi("extension", "call", id, "put", "--input", JSON.stringify({ name: "count", body: { list: [1] } }));
      await t.until("the odd one", async () => (await t.inside(PLAIN, "window.n === undefined")) === true);
      await t.inside(PLAIN, "count.set({ n: 8 })");
      await t.until("both again", async () => (await there("window.n")) === 8);
    });
  } finally {
    await other.close();
  }

  await step("the example keeps its text and its count", async () => {
    await t.install(t.folder("example"));
    await t.click("[data-testid=interface-tile]", "Example");
    const EXAMPLE = "Interface Example";
    await t.until("it", () => t.inside(EXAMPLE, "document.querySelector('#stores')?.dataset.ready"));
    await t.inside(EXAMPLE, `(() => { const text = document.querySelector("#stores textarea"); text.value = "kept"; text.dispatchEvent(new Event("input")); document.querySelector("#stores button").click(); window.old = true; })()`);
    assert.equal(await t.inside(EXAMPLE, "document.querySelector('#stores output').textContent"), "1");
    await reload();
    await t.until("a fresh one", () => t.inside(EXAMPLE, "window.old === undefined && document.querySelector('#stores')?.dataset.ready"));
    assert.deepEqual(await t.inside(EXAMPLE, "[document.querySelector('#stores textarea').value, document.querySelector('#stores output').textContent]"), ["kept", "0"]);
  });
}

// An interface and the app's page, with real clicks in its frame: toasts,
// navigation, copying, saving and links. What leaves the app goes to a log
// (t.outside).
import assert from "node:assert/strict";
import http from "node:http";

const EXAMPLE = "Interface Example";
const HOSTILE = "Interface Hostile";
const MOD = process.platform === "darwin" ? "meta" : "ctrl";
const K = { key: "k", code: "KeyK", keyCode: 75 };
const ESC = { key: "Escape", code: "Escape", keyCode: 27 };

export default async function (t, report) {
  const { page } = t;
  await t.install(t.folder("example"));
  const status = () => t.inside(EXAMPLE, "document.querySelector('#page [role=status]').textContent");
  const says = (text) => t.until(`"${text}"`, async () => (await status()) === text);
  const press = (what) => t.clickInside(EXAMPLE, `#page [data-do=${what}]`);
  const script = (what) => t.inside(EXAMPLE, `document.querySelector("#page [data-do=${what}]").click()`);
  const visit = async (label, title) => {
    await t.click("[data-testid=interface-tile]", label);
    await t.shows("[data-testid=interface-frame]");
    await t.until(title, () => t.inside(title, "document.readyState === 'complete' && marasi.ready().then(() => true)"));
  };
  const last = () => t.outside().at(-1);

  await visit("Example", EXAMPLE);
  await report.check("a click on the app's own page doesn't count for the interface", async () => {
    await script("copy");
    await says("copy: needs_click");
    await script("open-file");
    await says("open-file: needs_click");
    await script("confirm");
    await says("confirm: needs_click");
  });
  await report.check("a toast says whose it is", async () => {
    await script("toast");
    await t.shows("[data-testid=toast]", "Interface Example: Saved by the example");
  });
  await report.check("copying, saving and opening files work after a real click", async () => {
    await press("copy");
    await says("copy: null");
    assert.deepEqual(last(), { did: "copy", what: "Copied by the example" });
    await press("save");
    await says("save: true");
    assert.deepEqual(last(), { did: "save", what: "example.csv", content: Buffer.from("id,name\n1,é\n").toString("base64") });

    // open_file returns null when cancelled (stand-in absent).
    t.stageOpenFile(null);
    await press("open-file");
    await says("open-file: null");

    // open_file returns { name, data } when a file is chosen.
    t.stageOpenFile('{"imported":true}');
    await press("open-file");
    await says('open-file: {"name":"picked.json","text":"{\\"imported\\":true}"}');

    // open_file refuses files exceeding max_bytes.
    t.stageOpenFile("x".repeat(32));
    assert.equal(await t.inside(EXAMPLE, `marasi.ui.open_file({ max_bytes: 16 }).then(() => "ok", (err) => err.code)`), "file_too_large");
    t.stageOpenFile(null);
  });
  await report.check("confirm renders a rig-prefixed plain-text modal and resolves the user choice", async () => {
    await press("confirm");
    await t.shows(".modal-header", "Interface Example: Clear <b>items</b>");
    const htmlCheck = await page.evaluate(`({ headerBold: Boolean(document.querySelector(".modal-header b")), bodyItalic: Boolean(document.querySelector(".modal-body i")), bodyText: document.querySelector(".modal-body").textContent })`);
    assert.deepEqual(htmlCheck, { headerBold: false, bodyItalic: false, bodyText: "Remove <i>all</i> rows?" });
    await t.click(".modal footer button", "Clear");
    await says("confirm: true");
    await t.gone(".modal-backdrop");

    await press("confirm");
    await t.shows(".modal-header", "Interface Example: Clear <b>items</b>");
    await t.click(".modal footer button", "Keep");
    await says("confirm: false");
    await t.gone(".modal-backdrop");
  });
  await report.check("prettify formats JSON and HTTP messages off-thread", async () => {
    await script("prettify");
    await says('prettify: {"text":"{\\n  \\"a\\": 1,\\n  \\"b\\": 2\\n}","changed":true}');
    const httpFormatted = await t.inside(EXAMPLE, `marasi.ui.prettify('HTTP/1.1 200 OK\\r\\nContent-Type: application/json\\r\\n\\r\\n{"k":1}', { kind: "http-response" })`);
    assert.equal(httpFormatted.changed, true);
    assert.ok(httpFormatted.text.includes('  "k": 1'));
  });
  await report.check("a few seconds after the click it is refused", async () => {
    const before = t.outside().length;
    await press("late");
    await t.until("the refusal", async () => (await status()) === "late: needs_click");
    assert.equal(t.outside().length, before);
  });

  const link = "#page a[href^=https]";
  await report.check("a link opens in the browser", async () => {
    await t.clickInside(EXAMPLE, link);
    await t.until("the browser", () => last().did === "open");
    assert.deepEqual(last(), { did: "open", what: "https://example.com/docs?from=example" });
  });
  await report.check("another kind of link does nothing, and one within the page scrolls", async () => {
    const before = t.outside().length;
    await t.clickInside(EXAMPLE, "#page a[href^=mailto]");
    await t.clickInside(EXAMPLE, "#page a[href^='#']");
    await t.wait(500);
    assert.equal(t.outside().length, before);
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
  await report.check("in a process of its own it gets no further than what the approval warns of", async () => {
    const lines = await t.printed(hostile);
    const { known } = lines.find((line) => line.known);
    assert.deepEqual(lines.filter(({ got, attack }) => got && !known.includes(attack)).map(({ attack }) => attack), []);
  });
  await report.check("after a real click, its faked ones open one address and no more", async () => {
    const before = t.outside().length;
    await t.clickInside(HOSTILE, "h1");
    await t.inside(HOSTILE, `fakeClicks("${t.listener.url}/faked")`);
    await t.until("the browser", () => t.outside().length > before);
    await t.wait(700);
    assert.deepEqual(t.outside().slice(before), [{ did: "open", what: `${t.listener.url}/faked?data=0` }]);
  });

  await report.check("nor does a real click let it open another kind of address, a window or anything else", async () => {
    const windows = async () => (await page.call("Target.getTargets")).targetInfos.filter(({ type }) => type === "page").length;
    const before = { windows: await windows(), outside: t.outside().length };
    await t.clickInside(HOSTILE, "h1");
    assert.equal(await t.inside(HOSTILE, "navigator.userActivation.isActive"), true);
    await t.inside(HOSTILE, "fakeOddClicks()");
    assert.equal(await t.inside(HOSTILE, `leaveWithAClick("${t.listener.url}/with-a-click")`), "");
    await t.wait(500);
    assert.equal(t.outside().length, before.outside);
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
    assert.equal(t.outside().length, before);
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
  });

  // Dedicated rig for open: { type: "interface", focus }, Lua/JS badges, and Ledger rig source exclusion.
  const WORKFLOW = "Workflow Rig";
  const workflowManifest = {
    id: "tfkr/workflow-rig",
    name: WORKFLOW,
    version: "1.0.0",
    permissions: ["traffic:read", "network"],
    min_api_level: 1,
    actions: [
      { id: "open-self", label: "Open Workflow", on: "project", route: "open_self" },
    ],
    clients: {
      "marasi-app": {
        ui: "assets/index.html",
        sdk: 1,
        rail: { label: "Workflow", icon: "zap" },
      },
    },
  };
  const workflowRoutes = `
return {
  open_self = {
    description = "Open this rig's own interface with focus.",
    handler = function()
      return { open = { type = "interface", focus = "cold-item-1" } }
    end,
  },
  emit_notify = {
    description = "Emit a notify event targeting this rig's interface.",
    handler = function(input)
      marasi:emit("notify", { message = "Check workflow item", open = { type = "interface", focus = input.focus } })
      return { ok = true }
    end,
  },
  emit_badge = {
    description = "Emit a badge event from Lua.",
    handler = function(input)
      marasi:emit("badge", input)
      return { ok = true }
    end,
  },
  send_rig_req = {
    description = "Send a RequestBuilder request and return the stored pair ID.",
    handler = function(input)
      local res = marasi:request_builder():set_method("GET"):set_url(input.url):send()
      return { id = res:id() }
    end,
  },
}
`;
  const workflowHtml = `<!doctype html><title>${WORKFLOW}</title><body data-ready="0"><h1>${WORKFLOW}</h1><script>
    window.focused = [];
    marasi.ui.on_focus((value) => window.focused.push(value));
    marasi.ready().then(() => { document.body.dataset.ready = "1"; });
  </script></body>`;
  const workflowId = await t.install(
    t.folder("workflow-rig", {
      "manifest.json": JSON.stringify(workflowManifest),
      "routes.lua": workflowRoutes,
      "assets/index.html": workflowHtml,
    }),
  );

  await report.check("Lua badge event works before mount, action opens interface with cold-open focus, JS set_badge updates & clears, and disable clears badge", async () => {
    // Emit a Lua badge BEFORE the interface has ever been mounted.
    await t.marasi("rig", "call", "tfkr/workflow-rig", "emit_badge", "--input", JSON.stringify({ count: 3, tone: "error" }));
    await t.until("rail error count badge from Lua", async () =>
      page.evaluate(`(() => {
        const tile = document.querySelector('[data-testid="interface-tile"][data-interface-id="${workflowId}"]');
        const badge = tile?.querySelector('[data-testid="interface-badge"]');
        return badge?.textContent === "3" && badge?.dataset.tone === "error";
      })()`),
    );

    // Run the project action from Rigging Overview on cold open -> opens /extension/<id> and delivers buffered focus.
    await t.click(".nav-rail a", "Rigging");
    await page.waitFor(`location.pathname.startsWith("/extensions")`);
    await t.click("[data-testid=extensions-page] [role=option]", WORKFLOW);
    await t.click("[data-testid=extension-actions] button", "Run");
    await page.waitFor(`location.pathname === "/extension/${workflowId}"`);
    await t.until("workflow interface ready and cold-open focus delivered", async () =>
      (await t.inside(WORKFLOW, `document.body.dataset.ready === "1" && JSON.stringify(window.focused) === '["cold-item-1"]'`)) === true,
    );

    // JS set_badge updates tone/dot/99+ cap and Lua {} clears it.
    await t.inside(WORKFLOW, `marasi.ui.set_badge({ dot: true, tone: "warning" })`);
    await t.until("rail warning dot from JS", async () =>
      page.evaluate(`(() => {
        const tile = document.querySelector('[data-testid="interface-tile"][data-interface-id="${workflowId}"]');
        const dot = tile?.querySelector('[data-testid="interface-badge-dot"]');
        return dot?.dataset.tone === "warning";
      })()`),
    );
    await t.inside(WORKFLOW, `marasi.ui.set_badge({ count: 120 })`);
    await t.until("rail 99+ neutral badge from JS", async () =>
      page.evaluate(`(() => {
        const tile = document.querySelector('[data-testid="interface-tile"][data-interface-id="${workflowId}"]');
        const badge = tile?.querySelector('[data-testid="interface-badge"]');
        return badge?.textContent === "99+" && badge?.dataset.tone === "neutral";
      })()`),
    );
    await t.marasi("rig", "call", "tfkr/workflow-rig", "emit_badge", "--input", "{}");
    await t.until("rail badge cleared by Lua {}", async () =>
      page.evaluate(`(() => {
        const tile = document.querySelector('[data-testid="interface-tile"][data-interface-id="${workflowId}"]');
        return !tile?.querySelector('[data-testid="interface-badge"]') && !tile?.querySelector('[data-testid="interface-badge-dot"]');
      })()`),
    );

    // Notify with open: { type: "interface", focus } navigates back and delivers live focus.
    await t.click(".nav-rail a", "Compass");
    await page.waitFor(`location.pathname.startsWith("/compass")`);
    await t.marasi("rig", "call", "tfkr/workflow-rig", "emit_notify", "--input", JSON.stringify({ focus: "notify-item-2" }));
    await t.shows("[data-testid=toast]", `${WORKFLOW}: Check workflow item`);
    await t.click("[data-testid=toast] button", "Show");
    await page.waitFor(`location.pathname === "/extension/${workflowId}"`);
    await t.until("live notify focus delivered", async () =>
      (await t.inside(WORKFLOW, `JSON.stringify(window.focused) === '["cold-item-1","notify-item-2"]'`)) === true,
    );

    // Disable clears the badge (and re-enabling does not resurrect it).
    await t.inside(WORKFLOW, `marasi.ui.set_badge({ count: 5, tone: "error" })`);
    await t.until("badge set before disable", async () =>
      page.evaluate(`Boolean(document.querySelector('[data-testid="interface-tile"][data-interface-id="${workflowId}"] [data-testid="interface-badge"]'))`),
    );
    await t.marasi("rig", "disable", "tfkr/workflow-rig");
    await t.until("tile gone after disable", async () =>
      page.evaluate(`!document.querySelector('[data-testid="interface-tile"][data-interface-id="${workflowId}"]')`),
    );
    await t.marasi("rig", "enable", "tfkr/workflow-rig");
    await t.until("tile back without stale badge", async () =>
      page.evaluate(`(() => {
        const tile = document.querySelector('[data-testid="interface-tile"][data-interface-id="${workflowId}"]');
        return Boolean(tile) && !tile.querySelector('[data-testid="interface-badge"]') && !tile.querySelector('[data-testid="interface-badge-dot"]');
      })()`),
    );
  });

  await report.check("RequestBuilder returns stored pair ID and Ledger Hidden menu + marasi.traffic exclude rig traffic", async () => {
    const out = JSON.parse(await t.marasi("rig", "call", "tfkr/workflow-rig", "send_rig_req", "--input", JSON.stringify({ url: `${t.listener.url}/rig-probe` }), "--json"));
    const pairId = out?.result?.id ?? out?.id;
    assert.match(pairId, /^[0-9a-f-]{36}$/i);

    await visit("Workflow", WORKFLOW);
    const [allTraffic, withoutRig] = await t.inside(
      WORKFLOW,
      `Promise.all([marasi.traffic.list(), marasi.traffic.list({ exclude_source: ["rig"] })]).then(([a, b]) => [a.items.map((i) => i.id), b.items.map((i) => i.id)])`,
    );
    assert.ok(allTraffic.includes(pairId), "rig request must remain captured in project");
    assert.ok(!withoutRig.includes(pairId), "exclude_source: ['rig'] must hide rig request");

    await t.click(".nav-rail a", "Ledger");
    await page.waitFor(`location.pathname.startsWith("/ledger")`);
    await t.until("rig request visible in Ledger", () => page.evaluate(`document.body.innerText.includes("/rig-probe")`));
    await t.click("#ledgerHiddenButton");
    await t.shows("#ledgerSources [data-source=rig]", "Rigs");
    await t.click("#ledgerSources [data-source=rig] input");
    await t.until("rig request hidden in Ledger", () => page.evaluate(`!document.body.innerText.includes("/rig-probe")`));
    await t.click("#ledgerSources [data-source=rig] input");
    await t.until("rig request shown again in Ledger", () => page.evaluate(`document.body.innerText.includes("/rig-probe")`));
    await t.click("#ledgerHiddenButton");
  });

  await report.check("page-scoped ⌘K commands, native pair picker, CyberChef handoff, and rig_settings/messages open targets work end to end", async () => {
    // Capture a plain HTTP pair and a WebSocket pair for pair picker & messages modal checks.
    const server = http.createServer((req, res) => {
      if (req.url === "/sse") {
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        res.end("data: hello\n\n");
        return;
      }
      res.writeHead(200, { "Content-Type": "text/plain" }).end("ok");
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();
    const hit = (path) =>
      new Promise((resolve, reject) => {
        http
          .get({ host: "127.0.0.1", port: t.proxyPort, path: `http://127.0.0.1:${port}${path}`, headers: { Host: `127.0.0.1:${port}` } }, (res) => res.resume().on("end", resolve))
          .on("error", reject);
      });
    try {
      await hit("/picker-alpha");
      await hit("/sse");

      await visit("Example", EXAMPLE);

      const uncovered = () =>
        page.waitFor(
          `!document.querySelector(".modal-backdrop, dialog[open]") && !document.querySelector("[data-testid=interface-frame]")?.closest("[inert]") && getComputedStyle([...document.querySelectorAll("[data-testid=interface-frame]")].find((e) => e.getClientRects().length)?.querySelector("iframe") ?? document.body).pointerEvents !== "none"`,
        );

      // 1. Page-scoped ⌘K commands: register, verify plain-text escaping + group badge, invoke, and clear.
      await uncovered();
      await press("commands");
      await says("commands: null");
      await page.evaluate(`window.focus(); document.activeElement?.blur?.()`);
      await page.press(K, [MOD]);
      await t.shows("dialog[open]", "Run <b>Example</b> Check");
      const cmdCheck = await page.evaluate(`({
        hasBold: Boolean(document.querySelector("dialog[open] b")),
        hasChecksChip: document.querySelector("dialog[open]").textContent.includes("Checks"),
        hasReset: document.querySelector("dialog[open]").textContent.includes("Reset View"),
      })`);
      assert.deepEqual(cmdCheck, { hasBold: false, hasChecksChip: true, hasReset: true });
      await t.click("dialog[open] button", "Run <b>Example</b> Check");
      await t.gone("dialog[open]");
      await t.until("command callback fired", async () => (await t.inside(EXAMPLE, `JSON.stringify(window.commandHistory)`)) === '["run-check"]');

      // Commands are cleared when set_commands([]) is called.
      await t.inside(EXAMPLE, `marasi.ui.set_commands([])`);
      await page.evaluate(`window.focus(); document.activeElement?.blur?.()`);
      await page.press(K, [MOD]);
      await t.shows("dialog[open]", "Reload Interface");
      assert.equal(await page.evaluate(`document.querySelector("dialog[open]").textContent.includes("Reset View")`), false);
      await page.press(ESC);
      await t.gone("dialog[open]");

      // 2. Native Pair Picker: cancel -> null, single-select -> [summary], multi-select + query -> [summary].
      await uncovered();
      await press("pick-pairs");
      await t.shows("[data-testid=rig-pair-picker-title]", "Interface Example: Pick request");
      await t.shows("[data-testid=rig-pair-picker-row]", "/picker-alpha");
      await t.click("[data-testid=rig-pair-picker-cancel]");
      await t.gone("[data-testid=rig-pair-picker]");
      await says("pick-pairs: null");

      await uncovered();
      await press("pick-pairs");
      await t.shows("[data-testid=rig-pair-picker-row]", "/picker-alpha");
      await t.click("[data-testid=rig-pair-picker-row]", "/picker-alpha");
      await t.gone("[data-testid=rig-pair-picker]");
      await t.until("single pair picked", async () => (await status()).includes("/picker-alpha"));

      await t.inside(EXAMPLE, `window.pickPairsOptions = { multiple: true, query: 'path = "/picker-alpha"', title: "Choose <i>pairs</i>" }`);
      await uncovered();
      await press("pick-pairs");
      await t.shows("[data-testid=rig-pair-picker-title]", "Interface Example: Choose <i>pairs</i>");
      assert.equal(await page.evaluate(`Boolean(document.querySelector("[data-testid=rig-pair-picker-title] i"))`), false);
      await t.shows("[data-testid=rig-pair-picker-row]", "/picker-alpha");
      await t.click("[data-testid=rig-pair-picker-row]", "/picker-alpha");
      await t.click("[data-testid=rig-pair-picker-confirm]");
      await t.gone("[data-testid=rig-pair-picker]");
      await t.until("multi pair picked", async () => (await status()).includes("/picker-alpha"));

      // 3. Deeper ui.open targets: { type: "messages", id } (streamed pair opens MessagesModal, plain HTTP toasts).
      const [plainId, sseId] = await t.inside(
        EXAMPLE,
        `marasi.traffic.list({ limit: 50 }).then(({ items }) => [items.find((i) => i.path === "/picker-alpha")?.id, items.find((i) => i.path === "/sse")?.id])`,
      );
      assert.ok(plainId && sseId);
      await uncovered();
      await t.inside(EXAMPLE, `marasi.ui.open({ type: "messages", id: ${JSON.stringify(plainId)} })`);
      await t.shows("[data-testid=toast]", "Pair has no messages");
      await t.inside(EXAMPLE, `marasi.ui.open({ type: "messages", id: ${JSON.stringify(sseId)} })`);
      await t.shows(".modal-backdrop .msg-tabs", "Messages");
      await t.click(".modal-backdrop button[aria-label='Close modal']");
      await t.gone(".modal-backdrop");

      // 4. { type: "rig_settings" } navigates to /extensions focused on this rig.
      await uncovered();
      await press("open-settings");
      await page.waitFor(`location.pathname.startsWith("/extensions")`);
      await t.shows("[data-testid=extensions-page]", EXAMPLE);

      // 5. CyberChef handoff creates named recipe and navigates to /cyberchef.
      await visit("Example", EXAMPLE);
      await uncovered();
      await press("cyberchef");
      await page.waitFor(`location.pathname.startsWith("/cyberchef")`);
      await t.shows("[role=tablist]", "Example Payload");
    } finally {
      server.closeAllConnections();
      server.close();
    }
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

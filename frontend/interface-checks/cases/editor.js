// Opt-in CodeMirror 6 HTTP/code editor, worker-backed diff, and dual-rail pair
// view primitives (`clients["marasi-app"].editor: true`): verifies zero editor
// bundle overhead for non-editor rigs, and full editor header stack, long-line
// wrap guard, Prettify LRU, worker-backed lineDiff, and Ledger-style pair view
// inside the double-sandboxed view for opted-in rigs.
import assert from "node:assert/strict";

const pkg = (id, name, html, extra = {}) => ({
  "manifest.json": JSON.stringify({
    id: `tfkr/${id}`,
    name,
    version: "1.0.0",
    permissions: [],
    min_api_level: 1,
    clients: {
      "marasi-app": {
        ui: "assets/index.html",
        sdk: 1,
        ...extra,
      },
    },
  }),
  "assets/index.html": html,
});

export default async function (t, report) {
  const open = async (name) => {
    await t.click("[data-testid=interface-tile]", name);
    await t.shows("[data-testid=interface-page]");
  };
  const flip = () => t.click("[data-testid=color-scheme-tile]");

  await t.install(
    t.folder(
      "plain-rig",
      pkg("plain-rig", "Plain Rig", `<title>Plain Rig</title><body><div id="host"></div></body>`),
    ),
  );
  await t.install(
    t.folder(
      "editor-rig",
      pkg(
        "editor-rig",
        "Editor Rig",
        `<title>Editor Rig</title><body class="m-page">
          <div id="ed" style="height: 180px"></div>
          <div id="ed-header" style="height: 180px"></div>
          <div id="df" style="height: 180px"></div>
          <div id="pv" style="height: 240px"></div>
          <script>
            window.changes = [];
            window.edStates = [];
            window.ed = marasi.ui.create_editor(document.querySelector("#ed"), {
              value: 'GET /api/orders HTTP/1.1\\r\\nHost: example.com\\r\\nContent-Type: application/json\\r\\n\\r\\n{"id":1}',
              lang: "http-request",
              readonly: false,
              wrap: false,
              on_change: (v) => window.changes.push(v),
            });
            window.edHeader = marasi.ui.create_editor(document.querySelector("#ed-header"), {
              value: 'HTTP/1.1 200 OK\\r\\nContent-Type: application/json\\r\\n\\r\\n{"a":1,"b":2}',
              lang: "http-response",
              readonly: true,
              wrap: true,
              header: {
                title: "Response",
                controls: { prettify: true, wrap: true, search: true, copy: true, forms: ["http", "raw", "hex"] },
              },
              on_state_change: (s) => window.edStates.push(s),
            });
            window.df = marasi.ui.create_diff(document.querySelector("#df"), {
              left: 'HTTP/1.1 200 OK\\r\\n\\r\\n{"allow":false}',
              right: 'HTTP/1.1 200 OK\\r\\n\\r\\n{"allow":true}',
              left_label: "Before",
              right_label: "After",
              lang: "http-response",
              mode: "side-by-side",
              header: { title: "Diff", controls: { prettify: true, wrap: true, search: true, copy: true } },
            });
            window.pvLog = [];
            window.pv = marasi.ui.create_pair_view(document.querySelector("#pv"), {
              value: {
                request: 'GET /v1/users HTTP/1.1\\r\\nHost: app.local\\r\\n\\r\\n',
                response: 'HTTP/1.1 200 OK\\r\\nContent-Type: application/json\\r\\n\\r\\n{"users":["alice"]}',
              },
              readonly: true,
              command_strip: {
                title: "#1 GET 200 app.local/v1/users",
                highlight: "#ef4444",
                step: { on_step: (d) => window.pvLog.push("step:" + d) },
                maximisable: true,
                on_maximise: (m) => window.pvLog.push("max:" + m),
                on_close: () => window.pvLog.push("close"),
              },
              left_rail: {
                label: "Details",
                actions: [{ id: "meta", label: "Metadata", icon: "sliders" }],
                on_action: (id) => window.pvLog.push("left:" + id),
                custom_expanded: true,
              },
              right_rail: {
                label: "Actions",
                actions: [{ id: "replay", label: "Replay", icon: "play", shortcut: "R" }],
                on_action: (id) => window.pvLog.push("right:" + id),
              },
              extra_panes: [{ id: "notes", label: "Notes", position: "after" }],
            });
          </script>
        </body>`,
        { editor: true },
      ),
    ),
  );

  await report.check("non-editor rigs pay zero editor bundle overhead and get editor_not_enabled", async () => {
    await open("Plain Rig");
    await t.until("plain rig ready", () => t.inside("Plain Rig", "marasi.ready().then(() => true)"));
    const info = await t.inside(
      "Plain Rig",
      `(() => {
        const scripts = [...document.scripts].map((s) => s.textContent.length);
        let editorErr = "";
        let diffErr = "";
        let pairErr = "";
        try { marasi.ui.create_editor(document.querySelector("#host")); } catch (e) { editorErr = e.code; }
        try { marasi.ui.create_diff(document.querySelector("#host"), { left: "a", right: "b" }); } catch (e) { diffErr = e.code; }
        try { marasi.ui.create_pair_view(document.querySelector("#host"), {}); } catch (e) { pairErr = e.code; }
        return {
          scriptCount: scripts.length,
          maxScriptSize: Math.max(0, ...scripts),
          factoryLeaked: "__marasiEditorFactory" in window,
          editorErr,
          diffErr,
          pairErr,
        };
      })()`,
    );
    assert.equal(info.scriptCount, 1, "only the core SDK script should be injected");
    assert.ok(info.maxScriptSize < 100_000, `core SDK script unexpectedly large (${info.maxScriptSize} bytes)`);
    assert.equal(info.factoryLeaked, false);
    assert.equal(info.editorErr, "editor_not_enabled");
    assert.equal(info.diffErr, "editor_not_enabled");
    assert.equal(info.pairErr, "editor_not_enabled");
  });

  await report.check("opted-in editor renders native header, Prettify LRU, WRAP_LINE_LIMIT guard, worker diff, and dual-rail pair view", async () => {
    await open("Editor Rig");
    await t.until("editor rig ready", () =>
      t.inside(
        "Editor Rig",
        "Boolean(document.querySelector('#ed .cm-editor') && document.querySelector('#df .cm-mergeView') && document.querySelector('#pv [data-m-pair-view]'))",
      ),
    );
    const reqsBefore = t.requests.length;

    const initial = await t.inside(
      "Editor Rig",
      `(() => {
        ed.open_search();
        const searchOpen = Boolean(document.querySelector("#ed .cm-panel.cm-search"));
        ed.set_value('{"updated":true}');
        ed.set_lang("json");
        ed.set_wrap(true);
        ed.set_readonly(true);

        const headH = Math.round(document.querySelector("#ed-header [data-m-editor-head]").getBoundingClientRect().height);
        edHeader.set_title("Custom Response");
        const title = document.querySelector("#ed-header [data-m-editor-title]").textContent;
        edHeader.set_form("hex");
        const hexText = document.querySelector("#ed-header .cm-content").textContent;
        edHeader.set_form("http");

        return {
          factoryLeaked: "__marasiEditorFactory" in window,
          searchOpen,
          value: ed.get_value(),
          programmaticFiredOnChange: window.changes.length,
          wrapped: Boolean(document.querySelector("#ed .cm-lineWrapping")),
          headH,
          title,
          hasHex: hexText.includes("48 54 54 50"),
          sideBySideCount: document.querySelectorAll("#df .cm-mergeViewEditor").length,
          diffStats: df.get_stats(),
          bgBefore: getComputedStyle(document.querySelector("#ed .cm-editor")).backgroundColor,
        };
      })()`,
    );
    assert.equal(initial.factoryLeaked, false);
    assert.equal(initial.searchOpen, true);
    assert.equal(initial.value, '{"updated":true}');
    assert.equal(initial.programmaticFiredOnChange, 0);
    assert.equal(initial.wrapped, true);
    assert.equal(initial.headH, 24);
    assert.equal(initial.title, "Custom Response");
    assert.equal(initial.hasHex, true);
    assert.equal(initial.sideBySideCount, 2);
    assert.equal(initial.diffStats.changed_lines, 1);
    assert.equal(initial.diffStats.truncated, false);

    // Prettify toggle formats JSON body via bridge and caches in LRU.
    await t.inside("Editor Rig", `document.querySelector('#ed-header [data-m-editor-btn="prettify"]').click()`);
    await t.until("prettified JSON rendered", () =>
      t.inside("Editor Rig", `document.querySelector("#ed-header .cm-content").textContent.includes('"a": 1')`),
    );

    // WRAP_LINE_LIMIT (100k chars with spaces so longStrings doesn't fold it) pauses wrap & shows amber dot.
    await t.inside(
      "Editor Rig",
      `(edHeader.set_prettified(false), edHeader.set_value("word ".repeat(22000), { lang: "plain" }))`,
    );
    await t.until("wrap paused amber dot shown", () =>
      t.inside(
        "Editor Rig",
        `!document.querySelector("#ed-header [data-m-wrap-paused]").hidden && !document.querySelector("#ed-header .cm-lineWrapping")`,
      ),
    );

    // Pair view desktop dual-rail toggle, highlight stripe, and actions.
    const pvCheck = await t.inside(
      "Editor Rig",
      `(() => {
        const leftRailW = Math.round(document.querySelector('#pv [data-m-pv-rail="left"]').getBoundingClientRect().width);
        document.querySelector('#pv [data-m-pv-corner="left"]').click();
        const leftColW = Math.round(document.querySelector('#pv [data-m-pv-column="left"]').getBoundingClientRect().width);
        document.querySelector('#pv [data-m-pv-rail-btn][data-action-id="replay"]').click();
        document.querySelector('#pv [data-m-pv-win-btn="maximise"]').click();
        return {
          leftRailW,
          leftColW,
          stripeVisible: !document.querySelector("#pv [data-m-pv-stripe]").hidden,
          log: window.pvLog,
        };
      })()`,
    );
    assert.equal(pvCheck.leftRailW, 32);
    assert.equal(pvCheck.leftColW, 224);
    assert.equal(pvCheck.stripeVisible, true);
    assert.deepEqual(pvCheck.log, ["right:replay", "max:true"]);

    // Switch to unified diff mode.
    await t.inside("Editor Rig", `df.update({ mode: "unified", left: "line1\\nold", right: "line1\\nnew", lang: "plain" })`);
    await t.until("unified diff renders", () => t.inside("Editor Rig", `Boolean(document.querySelector("#df .cm-editor") && !document.querySelector("#df .cm-mergeView"))`));

    // Live theme flip updates CodeMirror theme inside the sandboxed view.
    const modeBefore = await t.inside("Editor Rig", "marasi.ui.theme.mode");
    await flip();
    await t.until("theme flipped", async () => (await t.inside("Editor Rig", "marasi.ui.theme.mode")) !== modeBefore);
    await t.until("editor background follows theme", async () => (await t.inside("Editor Rig", `getComputedStyle(document.querySelector("#ed .cm-editor")).backgroundColor`)) !== initial.bgBefore);

    // Destroy cleans up DOM cleanly.
    await t.inside("Editor Rig", `(ed.destroy(), edHeader.destroy(), df.destroy(), pv.destroy())`);
    assert.equal(await t.inside("Editor Rig", `document.querySelectorAll(".cm-editor").length`), 0);

    // Zero external network requests made by the sandboxed editor.
    const externalReqs = t.requests.slice(reqsBefore).filter(({ url }) => !url.startsWith(t.url) && !url.startsWith("data:") && !url.startsWith("blob:"));
    assert.deepEqual(externalReqs, []);
  });
}

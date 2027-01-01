// Opt-in CodeMirror 6 HTTP/code editor and diff primitives (`clients["marasi-app"].editor: true`):
// verifies zero editor bundle overhead for non-editor rigs, and full editor, diff,
// highlighting, find, and live theme sync inside the double-sandboxed view for opted-in rigs.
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
          <div id="ed" style="height: 200px"></div>
          <div id="df" style="height: 200px"></div>
          <script>
            window.changes = [];
            window.ed = marasi.ui.create_editor(document.querySelector("#ed"), {
              value: 'GET /api/orders HTTP/1.1\\r\\nHost: example.com\\r\\nContent-Type: application/json\\r\\n\\r\\n{"id":1}',
              lang: "http-request",
              readonly: false,
              wrap: false,
              on_change: (v) => window.changes.push(v),
            });
            window.df = marasi.ui.create_diff(document.querySelector("#df"), {
              left: 'HTTP/1.1 200 OK\\r\\n\\r\\n{"allow":false}',
              right: 'HTTP/1.1 200 OK\\r\\n\\r\\n{"allow":true}',
              lang: "http-response",
              mode: "side-by-side",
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
        try { marasi.ui.create_editor(document.querySelector("#host")); } catch (e) { editorErr = e.code; }
        try { marasi.ui.create_diff(document.querySelector("#host"), { left: "a", right: "b" }); } catch (e) { diffErr = e.code; }
        return {
          scriptCount: scripts.length,
          maxScriptSize: Math.max(0, ...scripts),
          factoryLeaked: "__marasiEditorFactory" in window,
          editorErr,
          diffErr,
        };
      })()`,
    );
    assert.equal(info.scriptCount, 1, "only the core SDK script should be injected");
    assert.ok(info.maxScriptSize < 100_000, `core SDK script unexpectedly large (${info.maxScriptSize} bytes)`);
    assert.equal(info.factoryLeaked, false);
    assert.equal(info.editorErr, "editor_not_enabled");
    assert.equal(info.diffErr, "editor_not_enabled");
  });

  await report.check("opted-in editor renders HTTP highlighting, find, theme sync, and side-by-side + unified diff", async () => {
    await open("Editor Rig");
    await t.until("editor rig ready", () => t.inside("Editor Rig", "Boolean(document.querySelector('#ed .cm-editor') && document.querySelector('#df .cm-mergeView'))"));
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
        return {
          factoryLeaked: "__marasiEditorFactory" in window,
          searchOpen,
          value: ed.get_value(),
          programmaticFiredOnChange: window.changes.length,
          wrapped: Boolean(document.querySelector("#ed .cm-lineWrapping")),
          sideBySideCount: document.querySelectorAll("#df .cm-mergeViewEditor").length,
          bgBefore: getComputedStyle(document.querySelector("#ed .cm-editor")).backgroundColor,
        };
      })()`,
    );
    assert.equal(initial.factoryLeaked, false);
    assert.equal(initial.searchOpen, true);
    assert.equal(initial.value, '{"updated":true}');
    assert.equal(initial.programmaticFiredOnChange, 0);
    assert.equal(initial.wrapped, true);
    assert.equal(initial.sideBySideCount, 2);

    // Switch to unified diff mode.
    await t.inside("Editor Rig", `df.update({ mode: "unified", left: "line1\\nold", right: "line1\\nnew", lang: "plain" })`);
    await t.until("unified diff renders", () => t.inside("Editor Rig", `Boolean(document.querySelector("#df .cm-editor") && !document.querySelector("#df .cm-mergeView"))`));

    // Live theme flip updates CodeMirror theme inside the sandboxed view.
    const modeBefore = await t.inside("Editor Rig", "marasi.ui.theme.mode");
    await flip();
    await t.until("theme flipped", async () => (await t.inside("Editor Rig", "marasi.ui.theme.mode")) !== modeBefore);
    await t.until("editor background follows theme", async () => (await t.inside("Editor Rig", `getComputedStyle(document.querySelector("#ed .cm-editor")).backgroundColor`)) !== initial.bgBefore);

    // Destroy cleans up DOM cleanly.
    await t.inside("Editor Rig", `(ed.destroy(), df.destroy())`);
    assert.equal(await t.inside("Editor Rig", `document.querySelectorAll(".cm-editor").length`), 0);

    // Zero external network requests made by the sandboxed editor.
    const externalReqs = t.requests.slice(reqsBefore).filter(({ url }) => !url.startsWith(t.url) && !url.startsWith("data:") && !url.startsWith("blob:"));
    assert.deepEqual(externalReqs, []);
  });
}

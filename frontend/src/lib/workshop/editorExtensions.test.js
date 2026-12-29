import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildWorkshopEditorState,
  createWorkshopCompartments,
  workshopCompartmentValues,
} from "./editorExtensions.js";

test("Workshop editor extensions build valid CodeMirror EditorState across every language, VM, mode, and flag", () => {
  const configs = [
    { lang: "lua", acKind: "lua", vm: "hooks", light: true, wrap: true, readonly: false, doc: "return { request = function(req) end }" },
    { lang: "lua", acKind: "lua", vm: "routes", light: false, wrap: false, readonly: false, doc: "return { ping = {} }" },
    { lang: "json", acKind: "manifest", vm: "all", light: true, wrap: true, readonly: false, doc: '{"id":"acme/demo"}' },
    { lang: "json", acKind: null, vm: "all", light: false, wrap: true, readonly: true, doc: '{"hooks":[]}' },
    { lang: "html", acKind: "html", vm: "all", light: true, wrap: true, readonly: false, doc: '<div class="m-page"></div>' },
    { lang: "css", acKind: "css", vm: "all", light: false, wrap: true, readonly: false, doc: ".m-pane { color: red; }" },
    { lang: "js", acKind: "js", vm: "all", light: true, wrap: true, readonly: false, doc: "window.marasi.ready();" },
    { lang: "xml", acKind: null, vm: "all", light: false, wrap: true, readonly: false, doc: "<svg></svg>" },
    { lang: "text", acKind: null, vm: "all", light: true, wrap: true, readonly: false, doc: "plain text" },
  ];

  for (const cfg of configs) {
    const compartments = createWorkshopCompartments();
    const values = workshopCompartmentValues(cfg);
    let observed = null;
    const state = buildWorkshopEditorState({
      doc: cfg.doc,
      compartments,
      values,
      onChange: (next) => {
        observed = next;
      },
    });
    assert.equal(state.doc.toString(), cfg.doc);
    assert.equal(state.readOnly, cfg.readonly);

    // Reconfiguring every compartment (e.g. toggling theme/wrap/readonly) produces a valid next state.
    const nextValues = workshopCompartmentValues({
      ...cfg,
      light: !cfg.light,
      wrap: !cfg.wrap,
      readonly: !cfg.readonly,
    });
    const nextState = state.update({
      effects: [
        compartments.theme.reconfigure(nextValues.theme),
        compartments.lang.reconfigure(nextValues.lang),
        compartments.ac.reconfigure(nextValues.ac),
        compartments.wrap.reconfigure(nextValues.wrap),
        compartments.vim.reconfigure(nextValues.vim),
        compartments.ro.reconfigure(nextValues.ro),
      ],
    }).state;
    assert.equal(nextState.readOnly, !cfg.readonly);
    assert.equal(observed, null);
  }
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { interfaceOf } from "./manifest.js";

const entry = { ui: "assets/web/index.html", sdk: 1 };
const read = (app, name = "Archive Tool") => interfaceOf({ name, clients: { "marasi-app": app } });

test("an interface is read from the app's clients entry, with defaults for what it leaves out", () => {
  assert.deepEqual(read({ ...entry, styles: false, background: true, editor: true, rail: { label: "Archive", icon: "archive" } }), {
    problem: "",
    ui: "assets/web/index.html",
    styles: false,
    background: true,
    editor: true,
    label: "Archive",
    title: "Archive · Archive Tool",
    icon: "archive",
  });
  assert.deepEqual(read(entry), { problem: "", ui: "assets/web/index.html", styles: true, background: false, editor: false, label: "Archive Tool", title: "Archive Tool", icon: "" });
});

test("a label shows as it is drawn, short, and beside the extension's name", () => {
  const { label, title } = read({ ...entry, rail: { label: " \u202eLed\u200dger\u0000\n\u2066 " } }, "Evil\u202e Tool");
  assert.deepEqual([label, title], ["Ledger", "Ledger · Evil Tool"]);
  assert.equal([...read({ ...entry, rail: { label: "é".repeat(99) } }).label].length, 20);
  assert.equal(read(entry, "x".repeat(99)).title, `${"x".repeat(31)}…`);
});

test("an extension without an entry has no interface, and no problem", () => {
  for (const manifest of [null, {}, { clients: {} }, { clients: { cli: { ui: 3 } } }, { clients: { "marasi-app": {} } }]) assert.equal(interfaceOf(manifest), null);
});

test("an unknown SDK version needs a newer app, whatever else that version brings", () => {
  assert.equal(read({ ui: "assets/web/", sdk: 2, rail: [] }).problem, "Needs a newer Marasi App");
});

test("a bad entry says which field is wrong", () => {
  const problems = [
    ["text", "clients.marasi-app isn't an object"],
    [null, "clients.marasi-app isn't an object"],
    [{ sdk: 1 }, "ui is missing"],
    [{ ...entry, ui: "web/index.html" }, "ui isn't an HTML file under assets/"],
    [{ ...entry, ui: "assets/../index.html" }, "ui isn't an HTML file under assets/"],
    [{ ...entry, ui: "assets/app.js" }, "ui isn't an HTML file under assets/"],
    [{ ui: entry.ui }, "sdk is missing"],
    [{ ...entry, sdk: "1" }, "sdk isn't a version number"],
    [{ ...entry, sdk: 0 }, "sdk isn't a version number"],
    [{ ...entry, styles: "no" }, "styles isn't true or false"],
    [{ ...entry, background: 1 }, "background isn't true or false"],
    [{ ...entry, editor: "yes" }, "editor isn't true or false"],
    [{ ...entry, rail: "Archive" }, "rail isn't an object"],
    [{ ...entry, rail: { label: " " } }, "rail.label isn't a name"],
    [{ ...entry, rail: { label: "\u202e\u200b" } }, "rail.label isn't a name"],
    [{ ...entry, rail: { icon: 4 } }, "rail.icon isn't an icon name"],
  ];
  for (const [app, problem] of problems) assert.equal(read(app).problem, `Interface: ${problem}`);
});

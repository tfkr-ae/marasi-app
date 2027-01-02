// The type definitions (sdk/marasi.d.ts) against the SDK as it runs: its
// methods, the fields their options take, and the events there are. What the
// methods answer is checked against a real Marasi, in
// frontend/interface-checks/cases/types.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import ts from "typescript";
import { openInterface, refusalOf } from "./testKit.js";

const ID = "01980000-0000-7000-8000-000000000001";
const PERMISSIONS = ["traffic", "logbook", "launchpad", "waypoints"].flatMap((space) => [`${space}:read`, `${space}:write`]).concat("scope:read", "ui:navigate");

const source = ts.createSourceFile("marasi.d.ts", readFileSync(new URL("./sdk/marasi.d.ts", import.meta.url), "utf8"), ts.ScriptTarget.Latest, true);
const declared = new Map();
source.forEachChild(function visit(node) {
  if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) declared.set(node.name.text, node);
  else ts.forEachChild(node, visit);
});

/** An interface's members by name, with those it extends. */
function membersOf(name) {
  const node = declared.get(name);
  const parents = (node.heritageClauses ?? []).flatMap(({ types }) => types.map((type) => type.expression.getText()));
  return new Map([...parents.flatMap((parent) => [...membersOf(parent)]), ...node.members.map((member) => [member.name.text, member])]);
}
const namesOf = (name) => [...membersOf(name).keys()].sort();
/** The interfaces that `type` names, in a union too. */
const interfacesIn = (type) => (ts.isUnionTypeNode(type) ? type.types.flatMap(interfacesIn) : ts.isTypeReferenceNode(type) && declared.has(type.typeName.getText()) ? [type.typeName.getText()] : []);

/** Every method, `{space, name, node}`; `space` is "" for the SDK's own. */
const methods = [...membersOf("SDK").values()].flatMap((member) => {
  if (ts.isMethodSignature(member)) return [{ space: "", name: member.name.text, node: member }];
  const space = member.name.text;
  return [...membersOf(member.type.getText()).values()].map((node) => ({ space, name: node.name.text, node }));
});
const inWords = ({ space, name }) => (space ? `${space}.${name}` : name);

async function open(t) {
  const kit = await openInterface({ permissions: PERMISSIONS, app: { page: { toastStore: { trigger: () => "1", close() {} } } } });
  t.after(kit.close);
  return kit.marasi;
}
const listIn = (message) => message.split(": ").at(-1).split(", ").sort();

test("the types have the SDK's methods and no more", async (t) => {
  const marasi = await open(t);
  const there = Object.entries(marasi).flatMap(([name, value]) => (typeof value === "function" ? [name] : Object.keys(value).map((method) => `${name}.${method}`)));
  assert.deepEqual(methods.map(inWords).sort(), there.sort());
  for (const { space, name, node } of methods) {
    const value = space ? marasi[space][name] : marasi[name];
    assert.equal(ts.isMethodSignature(node), typeof value === "function", inWords({ space, name }));
  }
});

test("the example uses every method", () => {
  const parts = new URL("../../../../interface-checks/extensions/example/web/parts/", import.meta.url);
  const text = readdirSync(parts).map((file) => readFileSync(new URL(file, parts), "utf8")).join("\n");
  // Called by name, or through its `use("space", "method", …)`, which has two for a finding and a test case.
  const used = new Set([...text.matchAll(/marasi\.([a-z_]+(?:\.[a-z_]+)?)/g)].map(([, name]) => name));
  for (const [, space, name] of text.matchAll(/use\("(\w+)", ["`]([^"`]+)["`]/g)) for (const kind of ["finding", "test_case"]) used.add(`${space}.${name.replace("${kind}", kind)}`);
  assert.deepEqual(methods.map(inWords).filter((name) => !used.has(name)), []);
});

test("the types have the fields that each method's options take", async (t) => {
  const marasi = await open(t);
  let checked = 0;
  for (const { space, name, node } of methods.filter((method) => method.space && ts.isMethodSignature(method.node))) {
    for (const [at, parameter] of node.parameters.entries()) {
      const options = interfacesIn(parameter.type).find((type) => /(Options|Fields)$/.test(type));
      if (!options) continue;
      const before = node.parameters.slice(0, at).map(({ name: what }) => (/id$/.test(what.getText()) ? ID : "x"));
      const { message } = await refusalOf(marasi[space][name](...before, { nothing: 1 }));
      assert.match(message, /^unknown field nothing/, inWords({ space, name }));
      assert.deepEqual(namesOf(options), listIn(message), inWords({ space, name }));
      checked++;
    }
  }
  assert.ok(checked >= 15, `${checked} options`);
});

test("the types have the events there are, and a toast's kinds", async (t) => {
  const kit = await openInterface({ permissions: PERMISSIONS, app: { page: { toastStore: { trigger: () => "1", close() {} } } } });
  t.after(kit.close);
  const said = [];
  kit.win.console.error = (err) => said.push(err.message);
  for (const [space, events] of [
    ["traffic", "TrafficEvents"],
    ["websocket", "WebSocketEvents"],
    ["streams", "StreamEvents"],
    ["documents", "DocumentEvents"],
    ["logbook", "LogbookEvents"],
    ["launchpad", "LaunchpadEvents"],
  ]) {
    kit.marasi[space].on("nothing", () => {});
    await kit.marasi.log("in order");
    assert.deepEqual(namesOf(events), listIn(said.pop()), space);
  }
  const kinds = declared.get("ToastKind").type.types.map((type) => type.literal.text);
  const { message } = await refusalOf(kit.marasi.ui.toast("x", "nothing"));
  assert.deepEqual([...message.matchAll(/"(\w+)"/g)].map(([, kind]) => kind).sort(), kinds.sort());
});

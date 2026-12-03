// Project names as Marasi takes them: the rename check and a duplicate's name.
import { test } from "node:test";
import assert from "node:assert/strict";
import { copyName, folderOf, renameCheck } from "./projectNames.js";

const p = (name, dir = "/Users/r/.marasi/projects") => ({ name, path: `${dir}/${name}.marasi` });
const acme = p("acme");
const beta = p("beta");
const all = [beta, acme, p("scratchpad"), p("ghost"), p("Zeta")];

// What renaming `project` to `name` would do, among `all`.
const check = (name, project = beta, projects = all) => renameCheck({ projects, project, name });

test("a new name is trimmed, with one .marasi suffix dropped", () => {
  assert.deepEqual(check("  beta-2026.marasi "), { name: "beta-2026", error: null, same: false });
});

test("an empty name, a separator, a colon, . or .. can't name a project", () => {
  for (const name of ["", "   ", ".marasi"]) assert.equal(check(name).error, "Name the project", JSON.stringify(name));
  for (const name of ["a/b", "a\\b", "c:d"]) assert.equal(check(name).error, "A name can't hold /, \\ or :", name);
  for (const name of [".", ".."]) assert.equal(check(name).error, "A name can't be . or ..", name);
  assert.equal(check("x.marasi.marasi").error, "Only one .marasi suffix");
  assert.equal(check("v1..2").error, null);
});

test("a name another project in the folder has, in any case, is taken", () => {
  assert.equal(check("ACME").error, "ACME already exists");
  // A project of that name elsewhere doesn't hold the name in this folder.
  const other = p("gamma", "/work");
  assert.equal(check("gamma", beta, [...all, other]).error, null);
});

test("a change of case alone gets its own message", () => {
  assert.equal(check("Beta").error, "Case-only rename not supported");
});

test("the same name changes nothing", () => {
  assert.deepEqual(check(" beta "), { name: "beta", error: null, same: true });
  assert.deepEqual(check("beta.marasi"), { name: "beta", error: null, same: true });
});

const listed = (...names) => names.map((name) => ({ name, path: `/p/${name}.marasi` }));
const named = (name) => listed(name)[0];

test("a copy takes <name>-copy when it is free", () => {
  assert.equal(copyName(listed("acme", "beta"), named("acme")), "acme-copy");
});

test("a copy skips -copy, -copy-2 … names already in its folder, in any case", () => {
  assert.equal(copyName(listed("acme", "acme-copy"), named("acme")), "acme-copy-2");
  assert.equal(copyName(listed("acme", "ACME-Copy", "acme-COPY-2", "acme-copy-4"), named("acme")), "acme-copy-3");
});

test("a copy stays in its source's folder, so only that folder's names are taken", () => {
  const elsewhere = [{ name: "acme-copy", path: "/work/acme-copy.marasi" }];
  assert.equal(copyName([...listed("acme"), ...elsewhere], named("acme")), "acme-copy");
  const windows = [{ name: "acme", path: "C:\\p\\acme.marasi" }, { name: "acme-copy", path: "C:\\p\\acme-copy.marasi" }];
  assert.equal(copyName([...windows, ...listed("acme-copy-2")], windows[0]), "acme-copy-2");
});

test("a copy of a copy adds its own -copy", () => {
  assert.equal(copyName(listed("acme-copy"), named("acme-copy")), "acme-copy-copy");
});

test("a project's folder is its path up to the last separator", () => {
  assert.equal(folderOf("/p/acme.marasi"), "/p");
  assert.equal(folderOf("C:\\p\\acme.marasi"), "C:\\p");
  assert.equal(folderOf("/acme.marasi"), "/");
  assert.equal(folderOf("acme.marasi"), "");
});

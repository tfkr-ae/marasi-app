import { test } from "node:test";
import assert from "node:assert/strict";
import { projectRows, sortBy, DEFAULT_SORT, PHONE_SORTS } from "./projectRows.js";

const now = Date.parse("2026-12-03T12:00:00Z");
const p = (name, { size = null, pairs = null, modifiedAt = "2026-12-01T12:00:00Z", dir = "/Users/r/.marasi/projects" } = {}) => ({
  name,
  path: `${dir}/${name}.marasi`,
  modifiedAt,
  size,
  pairs,
});

const acme = p("acme", { size: 3 * 1024 * 1024, pairs: 14211, modifiedAt: "2026-12-03T11:30:00Z" });
const beta = p("beta", { size: 2048, pairs: 3, modifiedAt: "2026-11-20T12:00:00Z" });
const zeta = p("Zeta", { size: 500, pairs: 900, modifiedAt: "2026-12-02T12:00:00Z" });
const ghost = p("ghost", { modifiedAt: "2026-12-03T09:00:00Z" });
const scratch = p("scratchpad", { size: 1024, pairs: 1, modifiedAt: "2026-10-01T12:00:00Z" });
const all = [beta, acme, scratch, ghost, zeta];

const names = (model) => model.rows.map((row) => row.project?.name ?? `path:${row.text}`);
const rows = (opts = {}) => projectRows({ projects: all, openPath: scratch.path, now, ...opts });

test("the list opens sorted by last change, newest first, with the open project first", () => {
  assert.deepEqual(names(rows()), ["scratchpad", "acme", "ghost", "Zeta", "beta"]);
  assert.deepEqual(names(rows({ sort: DEFAULT_SORT })), names(rows()));
});

test("each column sorts its own way, and a second click reverses it", () => {
  const by = (column, times = 1) => {
    let sort = DEFAULT_SORT;
    for (let i = 0; i < times; i++) sort = sortBy(sort, column);
    return names(rows({ sort }));
  };
  assert.deepEqual(by("name"), ["scratchpad", "acme", "beta", "ghost", "Zeta"]);
  assert.deepEqual(by("name", 2), ["scratchpad", "Zeta", "ghost", "beta", "acme"]);
  assert.deepEqual(by("size"), ["scratchpad", "acme", "beta", "Zeta", "ghost"]);
  assert.deepEqual(by("size", 2), ["scratchpad", "Zeta", "beta", "acme", "ghost"]);
  assert.deepEqual(by("pairs"), ["scratchpad", "acme", "Zeta", "beta", "ghost"]);
  assert.deepEqual(by("pairs", 2), ["scratchpad", "beta", "Zeta", "acme", "ghost"]);
  assert.deepEqual(by("modified"), ["scratchpad", "beta", "Zeta", "ghost", "acme"], "last change is the default, so one click reverses it");
});

test("unknown sizes, counts and dates sort after known ones", () => {
  const undated = { ...p("undated", { size: 1, pairs: 1 }), modifiedAt: "" };
  const model = projectRows({ projects: [undated, ...all], openPath: null, now });
  assert.equal(names(model).at(-1), "undated");
  assert.equal(names(projectRows({ projects: [undated, ...all], openPath: null, now, sort: sortBy(DEFAULT_SORT, "modified") })).at(-1), "undated");
});

test("the header counts every project and adds up only the sizes the service reported", () => {
  const model = rows({ filter: "acme" });
  assert.equal(model.count, 5, "the filter doesn't change the count");
  assert.equal(model.total, "3.0 MB", "3 MB + 2 KB + 500 B + 1 KB, ghost's unknown size left out");
  assert.equal(projectRows({ projects: [ghost], now }).total, "—", "no size known: an older Marasi");
  assert.equal(projectRows({ projects: [], now }).total, "—");
});

test("a row reads its size as Home does, its requests with grouped digits and unknowns as —", () => {
  const [, acmeRow, ghostRow] = rows().rows;
  assert.deepEqual([acmeRow.size, acmeRow.pairs], ["3.0 MB", "14,211"]);
  assert.deepEqual([ghostRow.size, ghostRow.pairs], ["—", "—"]);
  assert.equal(rows().rows.find((r) => r.project === zeta).size, "500 B");
});

test("a row's folder shows the home folder as ~", () => {
  const folder = (path) => projectRows({ projects: [{ ...ghost, path }], now }).rows[0].folder;
  assert.equal(folder("/Users/r/.marasi/projects/a.marasi"), "~/.marasi/projects");
  assert.equal(folder("/home/r/work/a.marasi"), "~/work");
  assert.equal(folder("/root/a.marasi"), "~");
  assert.equal(folder("C:\\Users\\r\\projects\\a.marasi"), "~\\projects");
  assert.equal(folder("/srv/marasi/a.marasi"), "/srv/marasi");
  assert.equal(folder("/Users/r.marasi"), "/Users", "a file in the users folder isn't under a home");
});

test("a row's last change reads as relative text", () => {
  const changed = (modifiedAt) => projectRows({ projects: [{ ...ghost, modifiedAt }], now }).rows[0].changed;
  assert.equal(changed("2026-12-03T11:59:30Z"), "Just now");
  assert.equal(changed("2026-12-03T11:30:00Z"), "30 minutes ago");
  assert.equal(changed("2026-12-01T12:00:00Z"), "2 days ago");
  assert.equal(changed("2026-08-02T12:00:00Z"), "2026-08-02");
  assert.equal(changed(""), "—");
});

test("the open project is marked open", () => {
  assert.deepEqual(rows().rows.map((r) => r.open), [true, false, false, false, false]);
});

test("the filter matches a name or a path, ignoring case", () => {
  assert.deepEqual(names(rows({ filter: "ZET" })), ["Zeta"]);
  assert.deepEqual(names(rows({ filter: " .marasi/projects/BE " })), ["beta"]);
  assert.deepEqual(names(rows({ filter: "nothing" })), [], "no match: Projects says so");
});

test("a typed path that matches no project offers to open it", () => {
  assert.deepEqual(rows({ filter: "/srv/other" }).rows, [
    { kind: "path", key: "path:/srv/other", text: "/srv/other", target: { path: "/srv/other.marasi" } },
  ]);
  assert.deepEqual(names(rows({ filter: "/projects/acme" })), ["acme"], "a path that matches lists the match");
  assert.deepEqual(names(rows({ filter: "elsewhere" })), [], "text with no separator isn't a path");
});

test("while another project opens, the open one can be opened to go back to it", () => {
  const [open] = rows({ manages: true, opening: true }).rows;
  assert.equal(open.open, true);
  assert.deepEqual(open.actions.open, { disabled: false, reason: null });
  assert.equal(open.actions.rename.disabled, true);
  assert.equal(open.actions.export.disabled, true);
});

test("the open project can be exported, not opened again, renamed or deleted, each with its reason", () => {
  const [open, other] = rows({ manages: true }).rows;
  assert.deepEqual(open.actions, {
    open: { disabled: true, reason: "Already open" },
    rename: { disabled: true, reason: "Switch to another project first" },
    duplicate: { disabled: false, reason: null },
    export: { disabled: false, reason: null },
    delete: { disabled: true, reason: "Switch to another project first" },
  });
  assert.deepEqual(other.actions, {
    open: { disabled: false, reason: null },
    rename: { disabled: false, reason: null },
    duplicate: { disabled: false, reason: null },
    export: { disabled: true, reason: "Open this project first" },
    delete: { disabled: false, reason: null },
  });
});

test("an older service offers only Open", () => {
  for (const row of rows({ manages: false }).rows) assert.deepEqual(Object.keys(row.actions), ["open"]);
});

test("Show in Finder and Open Other… are offered only where the files can be browsed", () => {
  const local = rows({ fileBrowsing: true });
  assert.deepEqual(local.rows[1].actions.reveal, { disabled: false, reason: null });
  assert.equal(local.openOther, true);
  const remote = rows({ fileBrowsing: false });
  assert.equal(remote.rows[1].actions.reveal, undefined);
  assert.equal(remote.openOther, false);
});

test("on a phone the sort select offers Recent, Largest, Most requests and Name", () => {
  assert.deepEqual(PHONE_SORTS.map((s) => s.label), ["Recent", "Largest", "Most requests", "Name"]);
  const pick = (label) => names(rows({ sort: PHONE_SORTS.find((s) => s.label === label).sort }));
  assert.deepEqual(pick("Recent"), ["scratchpad", "acme", "ghost", "Zeta", "beta"]);
  assert.deepEqual(pick("Largest"), ["scratchpad", "acme", "beta", "Zeta", "ghost"]);
  assert.deepEqual(pick("Most requests"), ["scratchpad", "acme", "Zeta", "beta", "ghost"]);
  assert.deepEqual(pick("Name"), ["scratchpad", "acme", "beta", "ghost", "Zeta"]);
});

test("no rows says why: nothing matches the filter, or there are no projects", () => {
  assert.equal(rows().empty, null);
  assert.equal(rows({ filter: "nothing-like-this" }).empty, "No projects match");
  assert.equal(projectRows({ projects: [], now }).empty, "No projects yet");
  assert.equal(rows({ filter: "/tmp/x.marasi" }).empty, null, "the Open path row");
});

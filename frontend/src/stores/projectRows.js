// The rows Projects (ProjectModal.svelte) draws, from the listed projects
// (`listProjects`): pure, so node --test covers it (projectRows.test.js).
import { openedAgo, parseTime } from "../lib/openProgress.js";
import { count, formatBytes } from "../lib/home/overview.js";
import { projectMatches, projectTarget } from "./projectApi.js";

const UNKNOWN = "—";

/** The sort Projects opens with: last change, newest first. */
export const DEFAULT_SORT = { by: "modified", reversed: false };

/** The sort after clicking `by`'s column: the same column reverses, another starts in its own order. */
export function sortBy(sort, by) {
  return sort.by === by ? { by, reversed: !sort.reversed } : { by, reversed: false };
}

// Each column's value, null when unknown, and its own order: name A–Z,
// the figures and the last change largest first.
const columns = {
  name: { value: (p) => p.name.toLowerCase(), ascending: true },
  size: { value: (p) => p.size, ascending: false },
  pairs: { value: (p) => p.pairs, ascending: false },
  modified: { value: (p) => nullIfNaN(parseTime(p.modifiedAt)), ascending: false },
};
const nullIfNaN = (n) => (Number.isNaN(n) ? null : n);

function compare(sort) {
  const { value, ascending } = columns[sort.by] ?? columns.modified;
  const direction = ascending !== sort.reversed ? 1 : -1;
  return (a, b) => {
    const x = value(a);
    const y = value(b);
    // Unknowns last, whichever way the column runs.
    if (x === null || y === null) return (x === null) - (y === null);
    return (x < y ? -1 : x > y ? 1 : 0) * direction;
  };
}

const enabled = { disabled: false, reason: null };
const refused = (reason) => ({ disabled: true, reason });
const SWITCH_FIRST = refused("Switch to another project first");

// What a row offers: Open always; Rename, Duplicate and Delete when the
// service manages projects (`manages`); Show in Finder where this machine
// can browse the files (`fileBrowsing`).
function actionsFor(open, { manages, fileBrowsing }) {
  const actions = { open: open ? refused("Already open") : enabled };
  if (manages) Object.assign(actions, { rename: open ? SWITCH_FIRST : enabled, duplicate: enabled, delete: open ? SWITCH_FIRST : enabled });
  if (fileBrowsing) actions.reveal = enabled;
  return actions;
}

/**
 * Projects' rows and header for `projects` (`listProjects`):
 * - `rows`: `{kind: "project", key, project, open, folder, size, pairs,
 *   changed, actions}` per project matching `filter`, the project at
 *   `openPath` first under every `sort`; `actions` maps each action shown
 *   to `{disabled, reason}`. A filter holding a path separator that matches
 *   nothing gives one `{kind: "path", key, text, target}` row instead.
 * - `count` and `total`: every project, and the sizes the service reported.
 * - `openOther`: whether to offer Open Other….
 * `manages` is whether the service can rename, duplicate and delete;
 * `fileBrowsing` whether this machine can browse the project files (a
 * local connection on the desktop).
 */
export function projectRows({ projects, openPath = null, filter = "", sort = DEFAULT_SORT, manages = true, fileBrowsing = false, now = Date.now() }) {
  const order = compare(sort);
  const sorted = [...projectMatches(projects, filter)].sort((a, b) => (b.path === openPath) - (a.path === openPath) || order(a, b));
  const rows = sorted.map((project) => ({
    kind: "project",
    key: project.path,
    project,
    open: project.path === openPath,
    folder: displayFolder(project.path),
    size: project.size === null ? UNKNOWN : formatBytes(project.size),
    pairs: project.pairs === null ? UNKNOWN : count(project.pairs),
    changed: openedAgo(project.modifiedAt, now) || UNKNOWN,
    actions: actionsFor(project.path === openPath, { manages, fileBrowsing }),
  }));
  const text = String(filter).trim();
  if (!rows.length && /[\\/]/.test(text)) rows.push({ kind: "path", key: `path:${text}`, text, target: projectTarget(text) });
  const total = projects.reduce((sum, p) => sum + (p.size ?? 0), 0);
  return { rows, count: projects.length, total: formatBytes(total), openOther: fileBrowsing };
}

// The folder holding `path`, with a home folder (/Users/x, /home/x, /root,
// C:\Users\x) as ~. The path is on the service's machine, so its home is
// read from the path rather than asked of this one.
function displayFolder(path) {
  const cut = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  const folder = cut > 0 ? path.slice(0, cut) : path;
  return folder.replace(/^(?:\/(?:Users|home)\/[^/]+|\/root|[A-Za-z]:\\Users\\[^\\]+)(?=$|[\\/])/, "~");
}

/**
 * What renaming `project` to the typed `name` would do, checked as Marasi
 * will (its CleanProjectName and taken-name rules): `{name, error, same}`,
 * with `name` trimmed and one ".marasi" dropped, `error` the reason Marasi
 * would refuse it (null when it wouldn't), and `same` true when nothing
 * changes. Only `projects` in the same folder can hold the name.
 */
export function renameCheck({ projects, project, name }) {
  const typed = String(name ?? "").trim();
  const clean = typed.endsWith(".marasi") ? typed.slice(0, -".marasi".length) : typed;
  const result = (error, same = false) => ({ name: clean, error, same });
  if (!clean.trim()) return result("Name the project");
  if (clean.endsWith(".marasi")) return result("Only one .marasi suffix");
  if (/[\\/:]/.test(clean)) return result("A name can't hold /, \\ or :");
  if (clean === "." || clean === "..") return result("A name can't be . or ..");
  if (clean === project.name) return result(null, true);
  const lower = clean.toLowerCase();
  if (lower === project.name.toLowerCase()) return result("Marasi can't change only the case of a name");
  const folder = folderOf(project.path);
  if (projects.some((p) => p.path !== project.path && folderOf(p.path) === folder && p.name.toLowerCase() === lower)) {
    return result(`${clean} already exists`);
  }
  return result(null);
}

function folderOf(path) {
  return path.slice(0, Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")));
}

/**
 * The name a duplicate of the project named `name` takes: the first of
 * `<name>-copy`, `<name>-copy-2`, `<name>-copy-3` … no listed project
 * (`projects`) has, ignoring case.
 */
export function copyName(projects, name) {
  const taken = new Set(projects.map((p) => p.name.toLowerCase()));
  const base = `${name}-copy`;
  if (!taken.has(base.toLowerCase())) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`.toLowerCase())) n++;
  return `${base}-${n}`;
}

// On a phone there are no column headers: a select beside the filter picks
// the sort, each in its default direction.
export const PHONE_SORTS = [
  { label: "Recent", sort: DEFAULT_SORT },
  { label: "Largest", sort: { by: "size", reversed: false } },
  { label: "Most requests", sort: { by: "pairs", reversed: false } },
  { label: "Name", sort: { by: "name", reversed: false } },
];

/**
 * What Escape or Android's Back undoes next in Projects: the action sheet's
 * delete confirm ("keep"), the action sheet ("sheet"), a row's rename or
 * delete confirm ("edit"), else nothing, so Projects closes (null).
 */
export function backStep({ sheet = false, confirming = false, renaming = false, deleting = false } = {}) {
  if (sheet && confirming) return "keep";
  if (sheet) return "sheet";
  if (renaming || deleting) return "edit";
  return null;
}

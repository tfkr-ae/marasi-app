// The rows Projects (ProjectModal.svelte) draws, from the listed projects
// (`listProjects`): pure, so node --test covers it (projectRows.test.js).
import { openedAgo, parseTime } from "../lib/openProgress.js";
import { count, formatBytes } from "../lib/home/overview.js";
import { projectMatches, projectTarget } from "./projectApi.js";
import { folderOf } from "./projectNames.js";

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
const OPEN_FIRST = refused("Open this project first");

// What a row offers: Open always (for the open project only while another
// is `opening`, to go back to it); Rename, Duplicate, Export (for the open
// project, unless another is opening) and Delete when the service manages
// projects (`manages`); Show in Finder where this machine can browse the
// files (`fileBrowsing`).
function actionsFor(open, { manages, fileBrowsing, opening }) {
  const actions = { open: open && !opening ? refused("Already open") : enabled };
  if (manages) {
    Object.assign(actions, {
      rename: open ? SWITCH_FIRST : enabled,
      duplicate: enabled,
      export: open && !opening ? enabled : OPEN_FIRST,
      delete: open ? SWITCH_FIRST : enabled,
    });
  }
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
 * - `count` and `total`: every project, and the sizes the service reported
 *   (— when it reported none, as an older Marasi doesn't).
 * - `empty`: why there are no rows ("No projects match", "No projects
 *   yet"), or null.
 * - `openOther`: whether to offer Open Other….
 * `manages` is whether the service can rename, duplicate and delete;
 * `fileBrowsing` whether this machine can browse the project files (a
 * local connection on the desktop); `opening` whether a project is opening.
 */
export function projectRows({ projects, openPath = null, filter = "", sort = DEFAULT_SORT, manages = true, fileBrowsing = false, opening = false, now = Date.now() }) {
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
    actions: actionsFor(project.path === openPath, { manages, fileBrowsing, opening }),
  }));
  const text = String(filter).trim();
  if (!rows.length && /[\\/]/.test(text)) rows.push({ kind: "path", key: `path:${text}`, text, target: projectTarget(text) });
  const sized = projects.filter((p) => p.size !== null && p.size !== undefined);
  const total = sized.length ? formatBytes(sized.reduce((sum, p) => sum + p.size, 0)) : UNKNOWN;
  const empty = rows.length ? null : projects.length ? "No projects match" : "No projects yet";
  return { rows, count: projects.length, total, empty, openOther: fileBrowsing };
}

// The folder holding `path`, with a home folder (/Users/x, /home/x, /root,
// C:\Users\x) as ~. The path is on the service's machine, so its home is
// read from the path rather than asked of this one.
function displayFolder(path) {
  return folderOf(path).replace(/^(?:\/(?:Users|home)\/[^/]+|\/root|[A-Za-z]:\\Users\\[^\\]+)(?=$|[\\/])/, "~");
}

// On a phone there are no column headers: a select beside the filter picks
// the sort, each in its default direction.
export const PHONE_SORTS = [
  { label: "Recent", sort: DEFAULT_SORT },
  { label: "Largest", sort: { by: "size", reversed: false } },
  { label: "Most requests", sort: { by: "pairs", reversed: false } },
  { label: "Name", sort: { by: "name", reversed: false } },
];

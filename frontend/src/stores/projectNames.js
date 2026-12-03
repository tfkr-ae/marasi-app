// Project names as Marasi takes them (its CleanProjectName and taken-name
// rules): the check Projects runs on a typed new name, and the name a
// duplicate takes. Pure, so node --test covers it (projectNames.test.js).
// A rename and a duplicate stay in the project's folder, and Marasi
// refuses a name only when that folder holds it, so only that folder's
// projects take names.

/**
 * The folder holding `path`: everything before its last / or \ ("/" for a
 * file at the root, "" for a bare name). The path is on the service's
 * machine, so either separator counts.
 */
export function folderOf(path) {
  const cut = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return cut > 0 ? path.slice(0, cut) : cut === 0 ? path[0] : "";
}

// The names, lower-cased, the listed projects in `folder` hold.
function namesIn(projects, folder, except = null) {
  return new Set(projects.filter((p) => p.path !== except && folderOf(p.path) === folder).map((p) => p.name.toLowerCase()));
}

/**
 * What renaming `project` to the typed `name` would do: `{name, error,
 * same}`, with `name` trimmed and one ".marasi" dropped, `error` the reason
 * Marasi would refuse it (null when it wouldn't), and `same` true when
 * nothing changes. Marasi refuses an empty name, a doubled .marasi, a /
 * or \, and exactly . or ..; a colon, which Marasi refuses only on
 * Windows, is refused everywhere, since the service's system isn't known.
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
  if (lower === project.name.toLowerCase()) return result("Case-only rename not supported");
  if (namesIn(projects, folderOf(project.path), project.path).has(lower)) return result(`${clean} already exists`);
  return result(null);
}

/**
 * The name a duplicate of `project` takes: the first of `<name>-copy`,
 * `<name>-copy-2`, `<name>-copy-3` … no listed project (`projects`) in its
 * folder has, ignoring case.
 */
export function copyName(projects, project) {
  const taken = namesIn(projects, folderOf(project.path));
  const base = `${project.name}-copy`;
  if (!taken.has(base.toLowerCase())) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`.toLowerCase())) n++;
  return `${base}-${n}`;
}

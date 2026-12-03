// The project store's api over the service client (see
// docs/agents/maps/marasi-service.md, "Adding a store to the service
// client"). `confirmSwitch` (the native unsaved-work prompt) and
// `loadProject` (the app's full project load) come from the app, and
// `recentProjects` (the projects opened on the active connection, from app
// config) too.
const projectEvents = [
  "project.opening",
  "project.upgrading",
  "project.waiting",
  "project.opened",
  "project.opening_failed",
];

export function createProjectApi(client, { confirmSwitch, loadProject, recentProjects = async () => [] }) {
  const namedProjects = () => client.get("/project/list").then((list) => list.items ?? []);
  return {
    /** The client bound to the connection it points at now (client.js). */
    bind: () => client.bind(),
    /**
     * The ids of the items Checkpoint holds; the service would wait for
     * them. Through `link`, a bind(), when given.
     */
    heldCheckpointIDs: async (link = client) => ((await link.get("/checkpoint")).items ?? []).map((item) => item.id),
    confirmSwitch,
    /**
     * Opens `{name}` or `{path}` on the service; resolves to its canonical
     * path. Through `link`, a bind(), when given: superseded once the client
     * moved to another connection.
     */
    open: async (target, link = client) => (await link.post("/project/open", target)).project,
    /**
     * The projects to offer, `[{name, path, modifiedAt}]`: those opened on
     * this connection, latest first, then the service's other named
     * projects, most recent first.
     */
    async listProjects() {
      const [items, recents] = await Promise.all([
        namedProjects(),
        recentProjects().catch((err) => {
          console.error("Reading recent projects failed:", err);
          return [];
        }),
      ]);
      const opened = (recents ?? []).map(({ name, path, opened }) => ({ name, path, modifiedAt: opened }));
      const known = new Set(opened.map((r) => r.path));
      const others = items
        .map(({ name, project, modified_at }) => ({ name, path: project, modifiedAt: modified_at }))
        .filter((p) => !known.has(p.path))
        .sort((a, b) => Date.parse(b.modifiedAt) - Date.parse(a.modifiedAt));
      return [...opened, ...others];
    },
    /** The service's named projects, `[{name, path}]`, the projects in its projects folder. */
    namedProjects: async () => (await namedProjects()).map(({ name, project }) => ({ name, path: project })),
    loadProject,
    /** Calls `handler(name, data)` for each project.* event; returns the unsubscribe. */
    onProjectEvent(handler) {
      const stops = projectEvents.map((name) => client.on(name, (data) => handler(name, data)));
      return () => stops.forEach((stop) => stop());
    },
  };
}

/**
 * The open the project picker's `r` asks for. A listed project
 * (`{name, path}` from `listProjects`) opens its exact path. Typed text
 * naming a directory opens by path, with ".marasi" added when missing;
 * other typed text opens by name in the service's projects.
 */
export function projectTarget(r) {
  if (typeof r === "object" && r?.path) return { path: r.path };
  const text = String(r).trim();
  if (!/[\\/]/.test(text)) return { name: text.replace(/\.marasi$/, "") };
  return { path: text.endsWith(".marasi") ? text : text + ".marasi" };
}

/** The listed projects (`listProjects`) whose name or path holds `input`. */
export function projectMatches(projects, input) {
  const text = String(input).trim().toLowerCase();
  if (!text) return projects;
  return projects.filter((p) => p.name.toLowerCase().includes(text) || p.path.toLowerCase().includes(text));
}

const withoutExt = (text) => text.toLowerCase().replace(/\.marasi$/, "");

/**
 * The project picker's rows for `input`: a `{kind: "create", text}` row
 * for typed text that names no listed project (ignoring case and
 * ".marasi"), then an `{kind: "open", project}` row per match. `selected`
 * is the row Enter takes: the named project, else the first match, else
 * the create row (-1 when there are no rows), so searching stays the default.
 */
export function pickerRows(projects, input) {
  const text = String(input).trim();
  const typed = withoutExt(text);
  const rows = projectMatches(projects, text).map((project) => ({ kind: "open", project }));
  const named = rows.findIndex(({ project }) => withoutExt(project.name) === typed || withoutExt(project.path) === typed);
  if (named >= 0) return { rows, selected: named };
  if (!text) return { rows, selected: rows.length ? 0 : -1 };
  return { rows: [{ kind: "create", text }, ...rows], selected: rows.length ? 1 : 0 };
}

/** What a picker row hands the modal's response; `projectTarget` turns it into the open. */
export function pickerChoice(row) {
  return row.kind === "create" ? row.text : row.project;
}

/** The project a create row makes: its name, and its path when typed as one (else null: the service's projects). */
export function newProject(text) {
  const target = projectTarget(text);
  if (target.name !== undefined) return { name: target.name, path: null };
  return { name: target.path.split(/[\\/]/).pop().replace(/\.marasi$/, ""), path: target.path };
}

/**
 * The service's projects folder, from its named projects
 * (`namedProjects`): the folder holding them, or null with none listed.
 */
export function projectsFolder(named) {
  const path = named?.[0]?.path;
  if (!path) return null;
  const cut = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return cut > 0 ? path.slice(0, cut) : null;
}

/**
 * What the New Project modal creates for the typed `name` in `folder` (null:
 * the service's projects folder, where `named` lists what is already there):
 * `{name, target, path}`, with `target` the open (`{name}` or `{path}`) and
 * `path` the file it makes (null when the projects folder is unknown), or
 * `{error}` for a name that can't be one, or one the projects folder holds.
 * A chosen folder's file is checked on this machine by the caller.
 */
export function newProjectPlan({ name, folder = null, named = [] }) {
  const clean = String(name ?? "").trim().replace(/\.marasi$/i, "").trim();
  if (!clean) return { error: "Name the project" };
  if (/[\\/]/.test(clean) || clean === "." || clean === "..") return { error: "A name can't hold / or \\" };
  if (folder) {
    const path = inFolder(folder, clean);
    return { name: clean, target: { path }, path };
  }
  const lower = clean.toLowerCase();
  if (named.some((p) => p.name.toLowerCase() === lower)) return { error: `${clean} already exists` };
  const home = projectsFolder(named);
  return { name: clean, target: { name: clean }, path: home ? inFolder(home, clean) : null };
}

// The project file `name` makes in `folder`, with the folder's separator.
function inFolder(folder, name) {
  const sep = folder.includes("\\") && !folder.includes("/") ? "\\" : "/";
  return folder.replace(/[\\/]+$/, "") + sep + name + ".marasi";
}

// The project store's api over the service client (see
// docs/agents/maps/marasi-service.md, "Adding a store to the service
// client"). `confirmSwitch` (the native unsaved-work prompt) and
// `loadProject` (the app's full project load) come from the app, and
// `recentProjects` (the projects opened on the active connection, from app
// config), `renameRecentProject` (moves one of them) and
// `removeRecentProject` (drops one) too.
import { openWebSocketCount } from "../lib/service/status.js";
import { folderOf } from "./projectNames.js";

const projectEvents = [
  "project.opening",
  "project.backing_up",
  "project.upgrading",
  "project.waiting",
  "project.opened",
  "project.opening_failed",
  "project.renamed",
  "project.duplicated",
  "project.deleted",
];

export function createProjectApi(
  client,
  {
    confirmSwitch,
    loadProject,
    recentProjects = async () => [],
    renameRecentProject = async () => {},
    removeRecentProject = async () => {},
  },
) {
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
     * moved to another connection. Aborting `signal` cancels the open,
     * and the service keeps its project unless it had switched already.
     */
    open: async (target, link = client, { signal } = {}) =>
      (await link.post("/project/open", target, undefined, { signal })).project,
    /** The path of the project the service has open. */
    openProject: async (link = client) => (await link.get("/service/status")).project,
    /** The number of open recorded WebSockets on the service, or 0 when unreported. */
    openWebSockets: async (link = client) => openWebSocketCount(await link.get("/service/status")),
    /**
     * The projects to offer, `{projects, manages}`. `projects` is
     * `[{name, path, modifiedAt, size, pairs}]`: those opened on this
     * connection, latest first, then the service's other named projects,
     * most recent first. `size` (bytes on disk) and `pairs` (requests) are
     * null when the service doesn't report them, as for a recent project it
     * doesn't list. `manages` is whether the service can rename, duplicate
     * and delete projects: an older one lists no `pairs` field at all.
     */
    async listProjects() {
      const [items, recents] = await Promise.all([
        namedProjects(),
        recentProjects().catch((err) => {
          console.error("Reading recent projects failed:", err);
          return [];
        }),
      ]);
      const figures = new Map(items.map((item) => [item.project, { size: numberOrNull(item.project_bytes), pairs: numberOrNull(item.pairs) }]));
      const unknown = { size: null, pairs: null };
      const opened = (recents ?? []).map(({ name, path, opened }) => ({ name, path, modifiedAt: opened, ...(figures.get(path) ?? unknown) }));
      const known = new Set(opened.map((r) => r.path));
      const others = items
        .map(({ name, project, modified_at }) => ({ name, path: project, modifiedAt: modified_at, ...figures.get(project) }))
        .filter((p) => !known.has(p.path))
        .sort((a, b) => Date.parse(b.modifiedAt) - Date.parse(a.modifiedAt));
      const manages = !items.length || items.some((item) => "pairs" in item);
      return { projects: [...opened, ...others], manages };
    },
    /**
     * Renames `target` (`projectTarget`) to `newName` on the service;
     * resolves to the renamed project's `{name, project}`, or rejects with
     * the service's coded error. Through `link`, a bind(), when given.
     */
    renameProject: (target, newName, link = client) => link.post("/project/rename", { ...target, new_name: newName }),
    /**
     * Copies `target` (`projectTarget`) to a project named `newName` in the
     * same folder; resolves to the copy's `{name, project}`, or rejects with
     * the service's coded error. Through `link`, a bind(), when given.
     */
    duplicateProject: (target, newName, link = client) => link.post("/project/duplicate", { ...target, new_name: newName }),
    /** Moves the active connection's recent project at `path` to `name` at `newPath`. */
    renameRecentProject,
    /**
     * Deletes `target` (`projectTarget`) on the service, with its WAL, SHM
     * and lock files; resolves to the deleted project's `{name, project}`,
     * or rejects with the service's coded error. Through `link`, a bind(),
     * when given.
     */
    deleteProject: (target, link = client) => link.post("/project/delete", { ...target }),
    /** Drops the active connection's recent project at `path`. */
    removeRecentProject,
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

const numberOrNull = (n) => (typeof n === "number" && Number.isFinite(n) ? n : null);

/**
 * The open Projects' `r` asks for. A listed project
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

/** The listed projects (`listProjects`) whose name or path holds `input`, ignoring case. */
export function projectMatches(projects, input) {
  const text = String(input).trim().toLowerCase();
  if (!text) return projects;
  return projects.filter((p) => p.name.toLowerCase().includes(text) || p.path.toLowerCase().includes(text));
}

/**
 * The service's projects folder, from its named projects
 * (`namedProjects`): the folder holding them, or null with none listed.
 */
export function projectsFolder(named) {
  const path = named?.[0]?.path;
  return path ? folderOf(path) || null : null;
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

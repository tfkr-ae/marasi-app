// Resolves the active rig interface route (`/extension/<id>`) across
// connection and project switches. Because each connection or project assigns
// its own installation UUID to the same rig package, remembering the viewed
// rig's `packageId` outside `InterfacePages` (which remounts on `pagesKey`)
// lets a switch seamlessly follow the same rig to its new installation UUID
// without flashing "Rig is gone".
import { INTERFACES_OFF, STATUS } from "../extensionText.js";
import { interfaceOf } from "./manifest.js";
import { interfaceIdOf, interfacePath } from "./route.js";

/** Whether the active connection is mid-switch or still loading its project. */
export const isConnectionLoading = (connection) =>
  Boolean(
    connection?.switching ||
      connection?.phase === "starting" ||
      connection?.phase === "connecting" ||
      (connection?.phase === "connected" && connection?.loaded === false),
  );

/** Key identifying the currently loaded connection session and project. */
export const routeContextKey = ({ session = 0, pagesKey = 0, project = null } = {}) =>
  `${session}\0${pagesKey}\0${project?.path ?? ""}\0${project?.token ?? ""}`;

function missingFor(ext, manifests) {
  if (ext.status !== "enabled") return `${ext.name}: ${STATUS[ext.status]?.label ?? ext.status}`;
  const read = manifests.find((m) => m.id === ext.id && m.digest === ext.digest);
  if (!read) return "";
  const ui = interfaceOf(read.manifest);
  if (!ui) return `${ext.name}: No interface`;
  if (ui.problem) return `${ext.name}: ${ui.problem}`;
  return "";
}

/**
 * Tracks the viewed rig interface route across `InterfacePages` remounts.
 * `resolve(...)` returns `{ id, ext, loading, redirectTo, missing }`:
 * - `loading` is true while the connection is switching or rigs haven't loaded.
 * - `redirectTo` is the replacement `/extension/<new-id>` path when a switch
 *   landed on a connection/project that installs the same `packageId` under a
 *   different installation UUID.
 * - `missing` is the status text to display once settled, or `""` while
 *   loading, redirecting, or openable.
 */
export function createInterfaceRouteResolver() {
  // The route id we last saw resolved (or kept across switches), and its package.
  let fromId = null;
  let packageId = null;
  // A redirect target issued for the current context, until `path` moves there.
  let pendingId = null;
  let pendingContext = null;
  // The last loaded context where `fromId` was settled (found or absent).
  let settledContext = null;

  function clear() {
    fromId = null;
    packageId = null;
    pendingId = null;
    pendingContext = null;
    settledContext = null;
  }

  return {
    reset: clear,
    resolve({
      path = "",
      allowed = true,
      connection = null,
      loaded = false,
      installed = [],
      manifests = [],
      context = "",
    }) {
      const id = interfaceIdOf(path);
      const loading = isConnectionLoading(connection) || !loaded;
      if (!id) {
        clear();
        return { id: null, ext: null, loading, redirectTo: null, missing: "" };
      }
      if (!allowed) {
        return { id, ext: null, loading: false, redirectTo: null, missing: INTERFACES_OFF };
      }
      if (loading) {
        // User navigated to a different rig id while still loading: don't carry the old package over.
        if (id !== fromId && id !== pendingId) {
          fromId = id;
          packageId = null;
          pendingId = null;
          pendingContext = null;
        }
        return { id, ext: null, loading: true, redirectTo: null, missing: "" };
      }

      const ext = installed.find((e) => e.id === id) ?? null;
      if (ext) {
        fromId = ext.id;
        packageId = ext.packageId || null;
        pendingId = null;
        pendingContext = null;
        settledContext = context;
        return { id, ext, loading: false, redirectTo: null, missing: missingFor(ext, manifests) };
      }

      // Not found by `id` in the loaded list.
      const sameTracked = id === fromId || id === pendingId;
      if (!sameTracked) {
        // User navigated directly to an unknown rig id.
        clear();
        fromId = id;
        settledContext = context;
        return { id, ext: null, loading: false, redirectTo: null, missing: "Rig is gone" };
      }

      // Keep suppressing "Rig is gone" while an issued redirect for this context is still in flight.
      if (pendingId && pendingContext === context && installed.some((e) => e.id === pendingId)) {
        return { id, ext: null, loading: false, redirectTo: interfacePath(pendingId), missing: "" };
      }

      // Follow by `packageId` only when arriving at a different loaded context
      // (connection or project switch), never on an unrelated later install in
      // the same already-settled project.
      if (packageId && context !== settledContext) {
        const match =
          installed.find((e) => e.packageId === packageId && e.status === "enabled") ??
          installed.find((e) => e.packageId === packageId) ??
          null;
        if (match) {
          pendingId = match.id;
          pendingContext = context;
          return { id, ext: null, loading: false, redirectTo: interfacePath(match.id), missing: "" };
        }
      }

      pendingId = null;
      pendingContext = null;
      settledContext = context;
      return { id, ext: null, loading: false, redirectTo: null, missing: "Rig is gone" };
    },
  };
}

/** App-wide route tracker shared across `InterfacePages` remounts (`pagesKey`). */
export const interfaceRoute = createInterfaceRouteResolver();

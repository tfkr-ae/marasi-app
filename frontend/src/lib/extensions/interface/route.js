// The page an extension's interface has in the app, one per installation.
const ROOT = "/extension/";

/** The path of `id`'s interface. */
export const interfacePath = (id) => `${ROOT}${id}`;

/** The extension whose interface `path` is, or null for another page. */
export const interfaceIdOf = (path) => (path.startsWith(ROOT) ? path.slice(ROOT.length) || null : null);

/**
 * `path` as a page the app may open by itself, when it starts or relaunches.
 * An interface never is: one that hangs the app would do so again.
 */
export const reopenablePath = (path) => (path.startsWith(ROOT) ? "/" : path);

import { BUILTIN_RAIL_PAGES, HOME_RAIL_PAGE } from "./railOrder.js";

// The connection window's title (GLOSSARY "Connection window"): project —
// connection — page. A part not known yet, such as the project while
// connecting, is left out; with none known it is the app's name.
export function windowTitle({ project, connection, page }) {
  return [project, connection, page].filter(Boolean).join(" — ") || "Marasi";
}

const PAGE_NAMES = Object.freeze({
  [HOME_RAIL_PAGE.route]: HOME_RAIL_PAGE.label,
  ...Object.fromEntries(BUILTIN_RAIL_PAGES.map((page) => [page.route, page.label])),
  "/settings": "Settings",
});

const EXTENSION_PREFIX = "/extension/";

// The page part of the title for a route: the name the rail gives it, an
// extension's name for its page, or null for a route the app doesn't name.
export function pageName(pathname) {
  if (typeof pathname !== "string") return null;
  if (pathname.startsWith(EXTENSION_PREFIX)) {
    const name = pathname.slice(EXTENSION_PREFIX.length);
    try {
      return decodeURIComponent(name) || null;
    } catch {
      return name || null;
    }
  }
  return PAGE_NAMES[pathname] ?? null;
}

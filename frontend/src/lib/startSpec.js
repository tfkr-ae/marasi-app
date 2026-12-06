// A connection window's start spec: the connection and page Go opened it on
// (window_open.go's windowURL), in its URL's query. The connection store
// starts on the connection instead of active_connection, and the layout goes
// to the page once the project has loaded. A window opened without one (the
// first window, the server build, mobile) starts on active_connection and Home.

// The query parameters; Go writes the same names (startConnectionParam,
// startPageParam).
export const START_CONNECTION_PARAM = "connection";
export const START_PAGE_PARAM = "page";

/** Reads `{connectionId, page}` from a URL's query string; null where it names none. */
export function readStartSpec(search) {
  const query = new URLSearchParams(search ?? "");
  const connectionId = query.get(START_CONNECTION_PARAM) || null;
  const page = query.get(START_PAGE_PARAM);
  return { connectionId, page: inAppPage(page) ? page : null };
}

// A page is a path inside the app other than Home: "/logbook", never
// "//host" or "/\host", which a browser reads as another origin.
function inAppPage(page) {
  return typeof page === "string" && page.length > 1 && page[0] === "/" && page[1] !== "/" && page[1] !== "\\";
}

/** This window's start spec, from its location. */
export const startSpec = readStartSpec(globalThis.location?.search);

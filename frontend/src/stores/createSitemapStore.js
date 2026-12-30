// The Ledger's sitemap dock: Marasi's sitemap (marasi docs/adr/2026-10-14-sitemap-is-stored-by-node-and-content-type.md), read a level at a
// time from ListSitemapChildren and never built here. Each open node keeps
// the children loaded so far; the dock shows the busiest few (the layout's
// window, `sitemapWindow`), then STEP more at a time, and reads the next page by cursor once the loaded ones
// run out.
//
// The ledger feeds it a context: the running query, its results' as_of, the
// exclusions and whether the first rows have loaded (the
// sitemap waits for them). The binding is in sitemapStore.js; tests load
// this with a fake API.
import { writable } from "svelte/store";
import { hiddenBy } from "../lib/ledger/contentTypes.js";
import { sourceOf } from "../lib/ledger/sources.js";
import { isAborted } from "../lib/service/errors.js";

/** Children read per ListSitemapChildren call: Marasi's page cap. */
export const FETCH_SIZE = 500;
/** Children each level shows at first, by layout (`sitemapWindow`). */
export const WINDOWS = { desktop: 50, unfolded: 25, phone: 10 };
/** Children each "Show more" adds. */
export const STEP = 50;
/**
 * How long the sitemap waits after a sitemap.changed (a rebuild, or another
 * client's delete) before reading the open levels again, so a burst reads once.
 */
export const SITEMAP_SETTLE_MS = 400;
/** Levels per ListSitemapLevels call: Marasi's MaxSitemapLevels. */
const MAX_LEVELS = 64;
/** Rows covered by a reload when no viewport has reported its visible rows yet. */
export const DEFAULT_VISIBLE_ROWS = 50;
/** How long scroll-driven lazy reloads wait to coalesce rapid scrolling. */
export const SCROLL_SETTLE_MS = 60;
/** Nodes one Expand all opens; pressing it again carries on from there. */
export const EXPAND_ALL_LIMIT = 512;
/** Pairs whose response is still awaited, kept to count their 5xx. */
const MAX_PENDING = 5000;

/**
 * Children each level shows at first: 50 on the desktop, 25 on a mobile app
 * at tablet width (the iPhone Duo unfolded), 10 at phone width.
 */
export function sitemapWindow({ mobile, phoneWidth }) {
  if (phoneWidth) return WINDOWS.phone;
  return mobile ? WINDOWS.unfolded : WINDOWS.desktop;
}

function emptyContext() {
  return { query: "", asOf: null, exclusion: [], sources: [], ready: false };
}

function initialState(scope = "all") {
  return {
    // The researcher's choice: "all" (All traffic), "in_scope" (In scope) or
    // "matching" (Matching the query). Matching only takes effect while a query runs.
    scope,
    context: emptyContext(),
    // Children each level shows before "Show more", from the layout.
    window: WINDOWS.desktop,
    // Loaded levels by node name, "" for the origins:
    // { children, cursor, more, loading, failed, stale }. `more` is how many
    // children "Show more" added past the window. `cursor` is the
    // next page's, null when every child is loaded. `stale` is true while a
    // reload has yet to read the level again: its children's counts are
    // from before the query or scope changed.
    levels: {},
    // Open node names.
    open: {},
    // False while Marasi's sitemap job is still placing older pairs.
    complete: true,
  };
}

/** The scope in effect: Matching the query needs a running query. */
export function sitemapScope(state) {
  if (state.scope === "matching") return state.context.query ? "matching" : "all";
  return state.scope === "in_scope" ? "in_scope" : "all";
}

/**
 * The header's host count, such as "12 hosts" or "500+ hosts"; none while
 * Marasi's sitemap job has yet to place a host.
 */
export function hostCountLabel(state) {
  const roots = state.levels[""];
  if (!roots) return "";
  const count = roots.children.length;
  if (count === 0 && !state.complete) return "";
  return `${count.toLocaleString()}${roots.cursor ? "+" : ""} ${count === 1 && !roots.cursor ? "host" : "hosts"}`;
}

/**
 * The dock's rows, top to bottom:
 *   { kind: "node", node, depth, open, loading, matching, dimmed, stale }
 *   { kind: "more", parent, depth, hidden, partial }  (partial: more pages follow)
 *   { kind: "loading", depth } / { kind: "failed", parent, depth }
 * `matching` is the node's matching count in All traffic with a query,
 * else null; a node without matches is dimmed. With `find`, only nodes
 * whose name contains it show, with the loaded nodes leading to them open.
 * `stale` marks a node whose counts are from before a reload that hasn't
 * read its level yet.
 */
export function sitemapRows(state, find = "", { isPartial, isIncluded, hasIncludedDescendant } = {}) {
  const needle = find.trim().toLowerCase();
  const rows = [];
  const effectiveScope = sitemapScope(state);
  const inScopeOnly = effectiveScope === "in_scope";
  const withMatching = effectiveScope !== "matching" && !!state.context.query;
  const nodeInScope = (node) => node.InScope !== false;
  const nodeIncluded = isIncluded ?? nodeInScope;
  const partialMemo = new Map();
  const inScopeMemo = new Map();
  // Whether an out-of-scope node has an in-scope loaded descendant (or matches
  // the caller's optional `isPartial` predicate for collapsed branches).
  const isNodePartial = (node) => {
    if (nodeInScope(node)) return false;
    if (partialMemo.has(node.Name)) return partialMemo.get(node.Name);
    const hit =
      (state.levels[node.Name]?.children ?? []).some((child) => branchInScope(child)) ||
      Boolean(isPartial?.(node));
    partialMemo.set(node.Name, hit);
    return hit;
  };
  // Whether a node or a loaded (or rule-predicted) descendant is in scope.
  const branchInScope = (node) => {
    if (inScopeMemo.has(node.Name)) return inScopeMemo.get(node.Name);
    const hit = nodeInScope(node) || isNodePartial(node);
    inScopeMemo.set(node.Name, hit);
    return hit;
  };
  // Inclusion filter for the "In scope" tab: keeps nodes matching scope
  // include rules (`nodeIncluded`) and ancestors of included descendants,
  // independent of the unmatched policy when `isIncluded` is supplied.
  const includedBranchMemo = new Map();
  const branchIncluded = (node) => {
    if (!isIncluded) return branchInScope(node);
    if (includedBranchMemo.has(node.Name)) return includedBranchMemo.get(node.Name);
    const hit =
      nodeIncluded(node) ||
      (state.levels[node.Name]?.children ?? []).some((child) => branchIncluded(child)) ||
      Boolean(hasIncludedDescendant(node));
    includedBranchMemo.set(node.Name, hit);
    return hit;
  };
  const leadsTo = new Map();
  // Whether a node's name or a loaded descendant's contains the needle.
  const matches = (node) => {
    if (leadsTo.has(node.Name)) return leadsTo.get(node.Name);
    if (inScopeOnly && !branchIncluded(node)) {
      leadsTo.set(node.Name, false);
      return false;
    }
    const selfHit = (!inScopeOnly || nodeIncluded(node)) && node.Name.toLowerCase().includes(needle);
    const hit =
      selfHit ||
      (state.levels[node.Name]?.children ?? []).some((child) => matches(child));
    leadsTo.set(node.Name, hit);
    return hit;
  };

  const walk = (parent, depth, filtering) => {
    const level = state.levels[parent];
    if (!level) return;
    let children = inScopeOnly ? level.children.filter((child) => branchIncluded(child)) : level.children;
    if (filtering) children = children.filter((child) => matches(child));
    const shown = children.slice(0, state.window + level.more);
    for (const node of shown) {
      const named = filtering && (!inScopeOnly || nodeIncluded(node)) && node.Name.toLowerCase().includes(needle);
      // A node shown only because a descendant matches opens to it.
      const open = !!state.open[node.Name] || (filtering && !named);
      const matching = withMatching ? (node.Matching ?? null) : null;
      const childLevel = state.levels[node.Name];
      rows.push({
        kind: "node",
        parent,
        node,
        depth,
        open,
        loading: !!childLevel?.loading,
        matching,
        dimmed: matching === 0,
        stale: !!level.stale,
        partialInScope: isNodePartial(node),
      });
      if (!open || !node.HasChildren) continue;
      if (!childLevel || (childLevel.loading && childLevel.children.length === 0)) {
        rows.push({ kind: "loading", parent: node.Name, depth: depth + 1 });
      } else if (childLevel.failed && childLevel.children.length === 0) {
        rows.push({ kind: "failed", parent: node.Name, depth: depth + 1 });
      } else {
        walk(node.Name, depth + 1, filtering && !named);
      }
    }
    const hidden = children.length - shown.length;
    if (hidden > 0 || (level.cursor && !filtering)) {
      rows.push({ kind: "more", parent, depth, hidden, partial: !!level.cursor });
    }
  };
  walk("", 0, needle !== "");
  return rows;
}

/**
 * The level names (always starting with "") needed to render `rows` cleanly:
 * each row's parent level, plus any open branch row whose own children sit
 * directly below it (even when its cached children are currently empty).
 */
export function visibleLevelsOf(rows) {
  const seen = new Set([""]);
  for (const row of rows) {
    if (row.parent) seen.add(row.parent);
    if (row.kind === "node" && row.open && row.node.HasChildren) seen.add(row.node.Name);
  }
  return [...seen];
}

// The names from an origin down to `leaf`: origin, origin/a, origin/a/b, …
function ancestry(leaf) {
  const origin = leaf.match(/^[^:/]+:\/\/[^/]+/)?.[0];
  if (!origin) return [];
  const names = [origin];
  let name = origin;
  for (const segment of leaf.slice(origin.length).split("/").filter(Boolean)) {
    name += "/" + segment;
    names.push(name);
  }
  return names;
}

function segmentOf(name, parent) {
  return parent === "" ? name : name.slice(parent.length + 1);
}

export function createSitemapStore(api) {
  let current = initialState();
  const { subscribe, set: setStore } = writable(current);
  function set(next) {
    current = next;
    setStore(next);
  }
  function update(fn) {
    set(fn(current));
  }
  function updateLevel(name, fn) {
    update((state) => ({ ...state, levels: { ...state.levels, [name]: fn(state.levels[name]) } }));
  }

  // Bumped on every reload and project switch: reads for an older one are
  // dropped and aborted on the service.
  let generation = 0;
  let genAbort = new AbortController();
  // Visible level names reported by the dock (`null` until a view attaches,
  // `[]` while collapsed/unmounted). Off-screen open levels stay stale after a
  // reload and fetch lazily once they scroll into view.
  let visible = null;
  let lazyTimer = null;
  let busyCount = 0;

  function nextGeneration() {
    generation++;
    busyCount = 0;
    clearTimeout(lazyTimer);
    lazyTimer = null;
    genAbort.abort();
    genAbort = new AbortController();
    return { gen: generation, signal: genAbort.signal };
  }
  const inflight = new Set();
  function track(promise) {
    inflight.add(promise);
    promise.finally(() => inflight.delete(promise));
    return promise;
  }

  // Live pairs wait here until the next flush. `pending` maps a pair's id
  // to its sitemap leaf until its response arrives.
  let requestBuffer = [];
  let responseBuffer = [];
  let pending = new Map();

  function request() {
    const { query, asOf, exclusion, sources } = current.context;
    const matching = sitemapScope(current) === "matching";
    return {
      Limit: FETCH_SIZE,
      Query: query,
      AsOf: query ? (asOf ?? "") : "",
      Matching: matching,
      // The ledger's exclusions go with each read, so a read never sees
      // an older one while the ledger is still saving it.
      Exclusion: [...exclusion],
      Sources: [...sources],
    };
  }

  function isReady() {
    const { ready, query, asOf } = current.context;
    return ready && (!query || Boolean(asOf));
  }

  function fetchInGroups(names, gen, signal) {
    if (names.length === 0) return Promise.resolve();
    const groups = [];
    for (let i = 0; i < names.length; i += MAX_LEVELS) groups.push(names.slice(i, i + MAX_LEVELS));
    return Promise.all(groups.map((group) => fetchLevels(group, gen, signal)));
  }

  function reloadTargets() {
    const candidates =
      visible !== null
        ? visible
        : visibleLevelsOf(sitemapRows(current).slice(0, DEFAULT_VISIBLE_ROWS));
    const seen = new Set([""]);
    for (const name of candidates) {
      if (name && current.open[name]) seen.add(name);
    }
    return [...seen];
  }

  function staleVisibleTargets() {
    if (!visible || visible.length === 0) return [];
    const out = [];
    for (const name of visible) {
      const level = current.levels[name];
      if (name !== "" && !current.open[name] && !level?.stale) continue;
      if (!level || (level.stale && !level.loading && !level.failed)) out.push(name);
    }
    return out;
  }

  function fetchStaleGroups(names, gen, signal) {
    if (names.length === 0) return Promise.resolve();
    busyCount++;
    return track(
      (async () => {
        try {
          await fetchInGroups(names, gen, signal);
        } finally {
          if (gen === generation) {
            busyCount = Math.max(0, busyCount - 1);
            if (busyCount === 0 && lazyTimer === null) flushStaleVisible();
          }
        }
      })(),
    );
  }

  function flushStaleVisible() {
    clearTimeout(lazyTimer);
    lazyTimer = null;
    if (!isReady() || busyCount > 0) return Promise.resolve();
    const needed = staleVisibleTargets();
    if (needed.length === 0) return Promise.resolve();
    return fetchStaleGroups(needed, generation, genAbort.signal);
  }

  /**
   * Reports the level names currently in view (`visibleLevelsOf(visibleRows)`),
   * or `[]` when the dock is hidden. Any open level in view that is still stale
   * from a reload (or missing) is fetched; `defer: true` coalesces rapid
   * scrolling by `SCROLL_SETTLE_MS`.
   */
  function setVisible(names, { defer = false } = {}) {
    visible = names == null ? null : [...new Set(names)];
    if (!visible || visible.length === 0) {
      clearTimeout(lazyTimer);
      lazyTimer = null;
      return Promise.resolve();
    }
    if (!isReady() || staleVisibleTargets().length === 0) return Promise.resolve();
    if (defer) {
      clearTimeout(lazyTimer);
      lazyTimer = setTimeout(() => {
        lazyTimer = null;
        flushStaleVisible();
      }, SCROLL_SETTLE_MS);
      lazyTimer.unref?.();
      return Promise.resolve();
    }
    return flushStaleVisible();
  }

  /**
   * Reads the origins and visible open levels again, keeping how many each
   * shows; every open level's counts show as stale until its read lands.
   * Off-screen open levels stay stale and read lazily once they scroll into
   * view (`setVisible`). One ListSitemapLevels call reads each batch (up to
   * MAX_LEVELS); a newer reload's answer wins. Closed levels are dropped and
   * read when they next open.
   */
  function reload() {
    const { gen, signal } = nextGeneration();
    const names = ["", ...Object.keys(current.levels).filter((name) => name !== "" && current.open[name])];
    const levels = {};
    for (const name of names) {
      const level = current.levels[name];
      if (level) levels[name] = { ...level, loading: false, failed: false, stale: true };
    }
    update((state) => ({ ...state, levels }));
    if (!isReady()) return Promise.resolve();
    return fetchStaleGroups(reloadTargets(), gen, signal);
  }

  // Reads a page of each of `names` in one call: the first page replaces
  // the level, a later one (in `cursors`) appends to it.
  function fetchLevels(names, gen, signal, cursors = {}) {
    update((state) => {
      const next = { ...state.levels };
      for (const name of names) {
        next[name] = { children: [], cursor: null, more: 0, ...next[name], loading: true, failed: false };
      }
      return { ...state, levels: next };
    });
    return track(
      api
        .listSitemapLevels({ ...request(), Nodes: names, Cursors: cursors }, { signal })
        .then((result) => {
          if (gen !== generation) return;
          if (result?.QueryError) throw new Error(result.QueryError.Message);
          const byNode = new Map((result?.Levels ?? []).map((level) => [level.Node, level]));
          update((state) => {
            const next = { ...state.levels };
            for (const name of names) {
              const page = byNode.get(name);
              const children = page?.Children ?? [];
              next[name] = {
                ...next[name],
                children: cursors[name] ? [...next[name].children, ...children] : children,
                cursor: page?.NextCursor ?? null,
                loading: false,
                failed: false,
                stale: false,
              };
            }
            return { ...state, complete: result?.Complete ?? true, levels: next };
          });
        })
        .catch((err) => {
          if (isAborted(err) || gen !== generation) return;
          console.error("Reading the sitemap levels failed:", err);
          update((state) => {
            const next = { ...state.levels };
            for (const name of names) {
              const prev = next[name];
              next[name] = {
                ...prev,
                loading: false,
                failed: true,
                stale: Boolean(prev?.stale && prev?.children?.length),
              };
            }
            return { ...state, levels: next };
          });
        }),
    );
  }

  function sameContext(a, b) {
    return (
      a.ready === b.ready &&
      a.query === b.query &&
      (!a.query || a.asOf === b.asOf) &&
      (a.exclusion === b.exclusion || a.exclusion.join("\n") === b.exclusion.join("\n")) &&
      a.sources.join() === b.sources.join()
    );
  }

  /**
   * Follows the ledger: { query, asOf, exclusion, sources, ready }. `query` is the
   * running query ("" in the live view) and `asOf` its results' as_of;
   * `ready` is whether the ledger's first rows have loaded since the
   * project opened. The sitemap reads again when any of them changes,
   * except the live view's as_of, which moves with every new pair.
   */
  function setContext(context) {
    const next = { ...emptyContext(), ...context, exclusion: context.exclusion ?? [], sources: context.sources ?? [] };
    // Once the project's first rows have loaded, later reads of the table
    // don't hold the sitemap back.
    next.ready = current.context.ready || !!next.ready;
    if (sameContext(current.context, next)) {
      // Live view as_of moves on every flush; avoid notifying subscribers when
      // no query depends on it.
      if (current.context.asOf !== next.asOf) current = { ...current, context: next };
      return;
    }
    update((state) => ({ ...state, context: next }));
    reload();
  }

  function setScope(scope) {
    const before = sitemapScope(current);
    update((state) => ({ ...state, scope }));
    if ((sitemapScope(current) === "matching") !== (before === "matching")) reload();
  }

  /** Opens or closes a node; its children load the first time it opens or when stale. */
  function toggle(name) {
    const open = !current.open[name];
    update((state) => ({ ...state, open: { ...state.open, [name]: open } }));
    if (!open || !isReady()) return;
    const level = current.levels[name];
    if (!level || level.failed || (level.stale && !level.loading)) {
      fetchLevels([name], generation, genAbort.signal);
    }
  }

  /**
   * Opens `names` and reads the levels among them that haven't loaded (or are
   * stale), in groups of MAX_LEVELS. A reload that is still to come reads them
   * otherwise.
   */
  async function openNodes(names, gen, signal) {
    update((state) => {
      const open = { ...state.open };
      for (const name of names) open[name] = true;
      return { ...state, open };
    });
    if (!isReady()) return;
    const unread = names.filter((name) => {
      const level = current.levels[name];
      return !level || level.failed || (level.stale && !level.loading);
    });
    await fetchInGroups(unread, gen, signal);
  }

  /**
   * Expands `name` and its branch descendants level by level (BFS), reusing
   * already-loaded levels and fetching unvisited ones via `listSitemapLevels`.
   * Bounded to at most `MAX_LEVELS` (64) levels opened/fetched per call, and
   * stops immediately if a reload or project switch bumps `generation`.
   */
  function expandSubtree(name) {
    if (!name) return Promise.resolve();
    const gen = generation;
    const signal = genAbort.signal;
    const run = (async () => {
      const visited = new Set();
      let frontier = [name];
      while (frontier.length > 0 && visited.size < MAX_LEVELS) {
        const remaining = MAX_LEVELS - visited.size;
        const wave = [];
        for (const nodeName of frontier) {
          if (wave.length >= remaining) break;
          if (visited.has(nodeName)) continue;
          visited.add(nodeName);
          wave.push(nodeName);
        }

        await openNodes(wave, gen, signal);
        if (gen !== generation) return;

        const next = [];
        for (const nodeName of wave) {
          const level = current.levels[nodeName];
          if (!level || level.failed) continue;
          for (const child of level.children) {
            if (child.HasChildren && !visited.has(child.Name)) next.push(child.Name);
          }
        }
        frontier = next;
      }
    })();
    return track(run);
  }

  // Bumped by Collapse all, which stops an Expand all still reading.
  let expansion = 0;

  /**
   * Expands the tree in two steps: the hosts while any is closed, then
   * everything below them, a level at a time. `rowsOf(state)` gives the
   * dock's rows, so only nodes it shows open: not those the find box, In
   * scope or "Show more" holds back. Opens at most EXPAND_ALL_LIMIT nodes,
   * and stops when a reload, project switch or Collapse all supersedes it.
   */
  function expandAll(rowsOf = sitemapRows) {
    const gen = generation;
    const signal = genAbort.signal;
    const run = expansion;
    const closed = () => rowsOf(current).filter((row) => row.kind === "node" && row.node.HasChildren && !row.open);
    const hosts = closed().filter((row) => row.depth === 0);
    if (hosts.length > 0) return track(openNodes(hosts.map((row) => row.node.Name), gen, signal));
    // Levels still being read, such as the hosts' after a quick second press.
    const reading = [...inflight];
    return track(
      (async () => {
        await Promise.allSettled(reading);
        // A node closed by hand meanwhile stays closed.
        const opened = new Set();
        while (gen === generation && run === expansion) {
          const names = closed()
            .map((row) => row.node.Name)
            .filter((name) => !opened.has(name))
            .slice(0, EXPAND_ALL_LIMIT - opened.size);
          if (names.length === 0) return;
          for (const name of names) opened.add(name);
          await openNodes(names, gen, signal);
        }
      })(),
    );
  }

  /** Shows STEP more of a level's children, reading the next page if needed. */
  function showMore(name) {
    const level = current.levels[name];
    if (!level) return;
    const more = level.more + STEP;
    updateLevel(name, (l) => ({ ...l, more }));
    if (level.stale) {
      if (!level.loading && isReady()) fetchLevels([name], generation, genAbort.signal);
      return;
    }
    if (current.window + more > level.children.length && level.cursor && !level.loading) {
      fetchLevels([name], generation, genAbort.signal, { [name]: level.cursor });
    }
  }

  /** Sets how many children each level shows at first (`sitemapWindow`). */
  function setWindow(window) {
    if (window > 0 && window !== current.window) update((state) => ({ ...state, window }));
  }

  function collapseAll() {
    expansion++;
    update((state) => ({ ...state, open: {} }));
  }

  // sitemap.changed: the stored sitemap changed under the loaded levels.
  let changedTimer = null;
  function onChanged() {
    clearTimeout(changedTimer);
    changedTimer = setTimeout(() => {
      reload();
    }, SITEMAP_SETTLE_MS);
  }

  function clear() {
    clearTimeout(changedTimer);
    nextGeneration();
    requestBuffer = [];
    responseBuffer = [];
    pending = new Map();
    set({ ...initialState(current.scope), window: current.window });
  }

  /**
   * Moves buffered traffic into the counts, in All and In scope modes only:
   * Matching the query follows its results' snapshot.
   *
   * Aggregates all per-leaf deltas first and updates each touched level's
   * children array at most once via an O(1) Map lookup, avoiding O(B × D × C)
   * array scans and clones during live traffic bursts.
   */
  function flush() {
    if (requestBuffer.length === 0 && responseBuffer.length === 0) return;
    const requests = requestBuffer;
    const responses = responseBuffer;
    requestBuffer = [];
    responseBuffer = [];
    const live = sitemapScope(current) !== "matching" && current.context.ready;
    // leaf -> { pairs, errors }
    const leafDeltas = live ? new Map() : null;
    const addLeaf = (leaf, pairs, errors) => {
      let entry = leafDeltas.get(leaf);
      if (!entry) {
        entry = { pairs: 0, errors: 0 };
        leafDeltas.set(leaf, entry);
      }
      entry.pairs += pairs;
      entry.errors += errors;
    };
    for (const req of requests) {
      // A hidden source's pair is never pending, so its response is ignored too.
      if (!req?.SitemapNode || current.context.sources.includes(sourceOf(req.Metadata))) continue;
      pending.set(String(req.ID), req.SitemapNode);
      if (pending.size > MAX_PENDING) pending.delete(pending.keys().next().value);
      if (live) addLeaf(req.SitemapNode, 1, 0);
    }
    const exclusion = current.context.exclusion;
    for (const res of responses) {
      const leaf = pending.get(String(res.ID));
      if (!leaf) continue;
      pending.delete(String(res.ID));
      if (!live) continue;
      if (hiddenBy(res.ContentType, exclusion)) {
        addLeaf(leaf, -1, 0);
      } else if (res.StatusCode >= 500) {
        addLeaf(leaf, 0, 1);
      }
    }
    if (!live || leafDeltas.size === 0) return;

    // Group ancestor updates by parent level: parent -> Map<childName, { pairs, errors, hasChildren }>.
    const byParent = new Map();
    const curLevels = current.levels;
    for (const [leaf, delta] of leafDeltas) {
      if (delta.pairs === 0 && delta.errors === 0) continue;
      const names = ancestry(leaf);
      let parent = "";
      for (let i = 0; i < names.length; i++) {
        if (!curLevels[parent]) break;
        const name = names[i];
        const hasChildren = i < names.length - 1;
        let map = byParent.get(parent);
        if (!map) {
          map = new Map();
          byParent.set(parent, map);
        }
        let d = map.get(name);
        if (!d) {
          d = { pairs: 0, errors: 0, hasChildren: false };
          map.set(name, d);
        }
        d.pairs += delta.pairs;
        d.errors += delta.errors;
        if (hasChildren) d.hasChildren = true;
        parent = name;
      }
    }
    if (byParent.size === 0) return;

    const levels = { ...curLevels };
    let anyChanged = false;
    for (const [parent, childDeltas] of byParent) {
      const level = levels[parent];
      const indexByName = new Map();
      for (let i = 0; i < level.children.length; i++) indexByName.set(level.children[i].Name, i);
      let children = null;
      for (const [name, d] of childDeltas) {
        if (d.pairs === 0 && d.errors === 0 && !d.hasChildren) continue;
        const at = indexByName.get(name);
        if (at !== undefined) {
          if (!children) children = level.children.slice();
          const node = children[at];
          children[at] = {
            ...node,
            Pairs: node.Pairs + d.pairs,
            Errors: node.Errors + d.errors,
            HasChildren: node.HasChildren || d.hasChildren,
          };
        } else if (!level.cursor && d.pairs > 0) {
          if (!children) children = level.children.slice();
          indexByName.set(name, children.length);
          children.push({
            Name: name,
            Segment: segmentOf(name, parent),
            Pairs: d.pairs,
            Errors: d.errors,
            HasChildren: d.hasChildren,
            InScope: true,
          });
        }
      }
      if (children) {
        levels[parent] = { ...level, children };
        anyChanged = true;
      }
    }
    if (anyChanged) update((state) => ({ ...state, levels }));
  }

  return {
    subscribe,
    setContext,
    setScope,
    setVisible,
    reload,
    toggle,
    expandSubtree,
    expandAll,
    showMore,
    setWindow,
    collapseAll,
    clear,
    onRequest: (req) => requestBuffer.push(req),
    onResponse: (res) => responseBuffer.push(res),
    onChanged,
    flush,
    async settled() {
      while (inflight.size > 0) await Promise.allSettled([...inflight]);
    },
  };
}

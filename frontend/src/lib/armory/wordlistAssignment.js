// Pure-JS Armory wordlist assignment state, edit reconciliation, wire payload
// resolution, byte-size formatting, and legacy-service refusal formatting.
// No DOM imports, so `node --test` runs it directly.

import { formatBytes } from "../home/overview.js";

const LEGACY_HARPOON_ERROR = /harpoon requires exactly one wordlist/i;

export const LEGACY_HARPOON_HINT =
  "Per-position harpoon wordlists require an updated Marasi service; use 'One for all' or update Marasi.";

/** Default per-template run settings kept in armoryStore. */
export function defaultRunSettings() {
  return {
    attackType: "harpoon",
    useHTTPS: true,
    maxConcurrent: 10,
    sharedWordlist: "",
    perPositionWordlists: {},
    harpoonPerPosition: false,
  };
}

/**
 * Normalizes a persisted or caller-supplied run settings object into the
 * current shape, preserving backwards compatibility when legacy
 * `selectedWordlists` arrays are passed.
 */
export function normalizeRunSettings(raw) {
  const base = defaultRunSettings();
  if (!raw || typeof raw !== "object") return base;

  const attackType = typeof raw.attackType === "string" ? raw.attackType : base.attackType;
  const useHTTPS = typeof raw.useHTTPS === "boolean" ? raw.useHTTPS : base.useHTTPS;
  const maxConcurrent = raw.maxConcurrent ?? base.maxConcurrent;
  const legacy = Array.isArray(raw.selectedWordlists)
    ? raw.selectedWordlists.filter((w) => typeof w === "string")
    : null;

  let sharedWordlist;
  if (typeof raw.sharedWordlist === "string") {
    sharedWordlist = raw.sharedWordlist;
  } else if (legacy && legacy.length > 0) {
    sharedWordlist = legacy[0] || "";
  } else {
    sharedWordlist = "";
  }

  let perPositionWordlists = {};
  if (raw.perPositionWordlists && typeof raw.perPositionWordlists === "object") {
    for (const [k, v] of Object.entries(raw.perPositionWordlists)) {
      if (typeof v === "string" && v) perPositionWordlists[k] = v;
    }
  } else if (legacy && legacy.length > 0) {
    legacy.forEach((w, index) => {
      if (w) perPositionWordlists[index] = w;
    });
  }

  let harpoonPerPosition;
  if (typeof raw.harpoonPerPosition === "boolean") {
    harpoonPerPosition = raw.harpoonPerPosition;
  } else if (legacy && attackType === "harpoon" && legacy.length > 1) {
    harpoonPerPosition = true;
  } else {
    harpoonPerPosition = false;
  }

  return {
    attackType,
    useHTTPS,
    maxConcurrent,
    sharedWordlist,
    perPositionWordlists,
    harpoonPerPosition,
  };
}

/**
 * Formats a wordlist's byte size from `GET /wordlist` metadata (e.g. `0 B`,
 * `512 B`, `1.4 KB`, `14.2 MB`) without opening or scanning files.
 */
export function formatWordlistSize(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return "0 B";
  return formatBytes(Math.round(n));
}

/** Human-readable message for missing per-position wordlists. */
export function missingWordlistError(count) {
  return `${count} payload ${count === 1 ? "position is" : "positions are"} missing a wordlist`;
}

/**
 * Maps a Marasi `POST /armory/run/validate` error to a structured user-facing
 * notice (`{ text, kind: "hint" | "error" }`).
 * - When per-position harpoon has missing wordlists and an older service answers
 *   `harpoon requires exactly one wordlist`, reports the missing count as an `"error"`.
 * - When an older Marasi service rejects distinct per-position `harpoon`
 *   wordlists with `harpoon requires exactly one wordlist`, returns the clear
 *   upgrade `"hint"`.
 * - All other errors (including `broadside requires exactly one wordlist`) stay `"error"`.
 */
export function formatValidationError(
  error,
  { attackType = "harpoon", wireWordlists = [], missingCount = 0 } = {},
) {
  const text = error instanceof Error ? error.message : String(error ?? "");
  if (!text) return { text: "", kind: "error" };
  const list = Array.isArray(wireWordlists) ? wireWordlists : [];
  if (attackType === "harpoon" && LEGACY_HARPOON_ERROR.test(text)) {
    if (missingCount > 0) {
      return { text: missingWordlistError(missingCount), kind: "error" };
    }
    if (list.length > 1 && list.every((w) => typeof w === "string" && w.length > 0)) {
      return { text: LEGACY_HARPOON_HINT, kind: "hint" };
    }
  }
  return { text, kind: "error" };
}

/**
 * Best-effort reconciles `perPositionWordlists` across template edits when
 * payload positions shift, are inserted, edited, or deleted.
 *
 * Matching precedence (tracking every prior position so unassigned slots do not
 * steal another slot's wordlist):
 *   1. Exact `(location, fallback)` match
 *   2. Same `location` (e.g. fallback edited in-place)
 *   3. Same 0-based `index` (e.g. parameter renamed in-place)
 */
export function syncWordlistAssignments(prevPositions, nextPositions, prevMap) {
  const next = Array.isArray(nextPositions) ? nextPositions : [];
  const map = prevMap && typeof prevMap === "object" ? prevMap : {};
  if (next.length === 0) return {};

  const prev = Array.isArray(prevPositions) ? prevPositions : [];
  if (prev.length === 0) {
    const kept = {};
    for (const pos of next) {
      const wl = map[pos.index];
      if (typeof wl === "string" && wl) kept[pos.index] = wl;
    }
    return kept;
  }

  const prevEntries = prev.map((p) => ({
    index: p.index,
    location: p.location || "",
    fallback: p.fallback ?? "",
    wordlist: typeof map[p.index] === "string" ? map[p.index] : "",
  }));

  const usedPrev = new Set();
  const matchedNext = new Set();
  const result = {};

  const claim = (nextPos, prevIdx) => {
    usedPrev.add(prevIdx);
    matchedNext.add(nextPos.index);
    const wl = prevEntries[prevIdx].wordlist;
    if (wl) result[nextPos.index] = wl;
  };

  // Pass 1: exact (location, fallback)
  for (const pos of next) {
    const loc = pos.location || "";
    const fb = pos.fallback ?? "";
    const hit = prevEntries.findIndex(
      (entry, i) => !usedPrev.has(i) && entry.location === loc && entry.fallback === fb,
    );
    if (hit >= 0) claim(pos, hit);
  }

  // Pass 2: same non-empty location (fallback edited)
  for (const pos of next) {
    if (matchedNext.has(pos.index)) continue;
    const loc = pos.location || "";
    if (!loc) continue;
    const hit = prevEntries.findIndex((entry, i) => !usedPrev.has(i) && entry.location === loc);
    if (hit >= 0) claim(pos, hit);
  }

  // Pass 3: same 0-based index (location renamed)
  for (const pos of next) {
    if (matchedNext.has(pos.index)) continue;
    const hit = prevEntries.findIndex((entry, i) => !usedPrev.has(i) && entry.index === pos.index);
    if (hit >= 0) claim(pos, hit);
  }

  return result;
}

/**
 * Resolves the exact `wordlists` array to send on the wire to Marasi's
 * validate/create run endpoints along with summary metadata for the UI.
 */
export function resolveWireWordlists({
  attackType = "harpoon",
  positions = [],
  sharedWordlist = "",
  perPositionWordlists = {},
  harpoonPerPosition = false,
} = {}) {
  const list = Array.isArray(positions) ? positions : [];
  const shared = typeof sharedWordlist === "string" ? sharedWordlist : "";
  const map = perPositionWordlists && typeof perPositionWordlists === "object" ? perPositionWordlists : {};

  if (attackType === "broadside" || (attackType === "harpoon" && !harpoonPerPosition)) {
    const missingCount = shared ? 0 : 1;
    return {
      wireWordlists: shared ? [shared] : [],
      perPosition: false,
      resolvedByPosition: [],
      missingCount,
      hasMissing: missingCount > 0,
      collapsed: false,
    };
  }

  if (attackType === "harpoon") {
    const resolved = list.map((p) => (map[p.index] || shared || ""));
    const missingCount = resolved.filter((w) => !w).length;
    if (list.length === 0) {
      return {
        wireWordlists: [],
        perPosition: true,
        resolvedByPosition: [],
        missingCount: 0,
        hasMissing: false,
        collapsed: false,
      };
    }
    const allAssigned = missingCount === 0;
    const allSame = allAssigned && resolved.every((w) => w === resolved[0]);
    return {
      wireWordlists: allSame ? [resolved[0]] : resolved,
      perPosition: true,
      resolvedByPosition: resolved,
      missingCount,
      hasMissing: missingCount > 0,
      collapsed: allSame && list.length > 1,
    };
  }

  // tandem | maelstrom
  const resolved = list.map((p) => map[p.index] || "");
  const missingCount = resolved.filter((w) => !w).length;
  return {
    wireWordlists: resolved,
    perPosition: true,
    resolvedByPosition: resolved,
    missingCount,
    hasMissing: missingCount > 0,
    collapsed: false,
  };
}

/**
 * Transitions harpoon between `One for all` (`false`) and `Per position` (`true`).
 * Switching to `Per position` seeds unassigned positions from `sharedWordlist`
 * when set; switching back keeps `perPositionWordlists` intact and seeds an
 * empty `sharedWordlist` from the first assigned position if available.
 */
export function switchHarpoonMode(
  { sharedWordlist = "", perPositionWordlists = {} },
  positions = [],
  nextPerPosition = false,
) {
  const nextMap = { ...(perPositionWordlists || {}) };
  let nextShared = sharedWordlist || "";

  if (nextPerPosition) {
    if (nextShared) {
      for (const p of positions || []) {
        if (!nextMap[p.index]) nextMap[p.index] = nextShared;
      }
    }
  } else if (!nextShared) {
    for (const p of positions || []) {
      if (nextMap[p.index]) {
        nextShared = nextMap[p.index];
        break;
      }
    }
  }

  return {
    harpoonPerPosition: Boolean(nextPerPosition),
    sharedWordlist: nextShared,
    perPositionWordlists: nextMap,
  };
}

/**
 * Switches attack type while preserving compatible wordlist assignments.
 * - Moving to a single-wordlist mode (`broadside`, or `harpoon` in `One for all`)
 *   with an empty `sharedWordlist` seeds it from the first assigned position.
 * - Moving to a per-position mode (`tandem` or `maelstrom`) with `sharedWordlist`
 *   set and empty `perPositionWordlists` seeds current positions from `sharedWordlist`.
 */
export function switchAttackType(
  { sharedWordlist = "", perPositionWordlists = {}, harpoonPerPosition = false },
  positions = [],
  nextAttackType = "harpoon",
) {
  const nextMap = { ...(perPositionWordlists || {}) };
  let nextShared = sharedWordlist || "";
  const needsShared = nextAttackType === "broadside" || (nextAttackType === "harpoon" && !harpoonPerPosition);

  if (needsShared && !nextShared) {
    for (const p of positions || []) {
      if (nextMap[p.index]) {
        nextShared = nextMap[p.index];
        break;
      }
    }
  } else if ((nextAttackType === "tandem" || nextAttackType === "maelstrom") && nextShared) {
    const hasAnyPerPos = Object.values(nextMap).some(Boolean);
    if (!hasAnyPerPos) {
      for (const p of positions || []) {
        nextMap[p.index] = nextShared;
      }
    }
  }

  return {
    attackType: nextAttackType,
    sharedWordlist: nextShared,
    perPositionWordlists: nextMap,
    harpoonPerPosition: Boolean(harpoonPerPosition),
  };
}

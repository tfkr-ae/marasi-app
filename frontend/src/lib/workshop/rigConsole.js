// Pure merging, formatting, and filtering for Workshop → Rigs Unified Console:
// combines `rig.log` (Lua logs), live `rig.event` payloads, and device-local
// `interfaceLogs` into one chronological stream with source filtering & Clear.

export const CONSOLE_FILTERS = Object.freeze([
  { key: "all", label: "All" },
  { key: "lua", label: "Lua" },
  { key: "event", label: "Events" },
  { key: "interface", label: "Interface" },
]);

function parseTimeMs(iso) {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

/** Formats an emitted `rig.event` name + payload into a single readable line. */
export function formatRigEventText(event, payload) {
  const name = String(event ?? "event");
  if (payload === undefined || payload === null) return name;
  if (typeof payload === "string") return payload ? `${name} ${payload}` : name;
  try {
    return `${name} ${JSON.stringify(payload)}`;
  } catch {
    return `${name} ${String(payload)}`;
  }
}

function luaKey(line, occurrence) {
  return `lua\u0000${line.time ?? ""}\u0000${line.source ?? ""}\u0000${line.level ?? ""}\u0000${line.text ?? ""}\u0000${occurrence}`;
}

function eventKey(ev, index) {
  return `event\u0000${ev.seq ?? index}\u0000${ev.time ?? ""}\u0000${ev.event ?? ""}`;
}

function interfaceKey(line, occurrence) {
  return `interface\u0000${line.time ?? ""}\u0000${line.level ?? ""}\u0000${line.text ?? ""}\u0000${occurrence}`;
}

/**
 * Merges `luaLogs` (`rig.log`), `rigEvents` (`rig.event`), and `interfaceLogs`
 * into one chronological array (oldest first), skipping any entries whose key
 * is present in `clearedKeys`, and returns `{ entries, filtered, counts }`.
 */
export function mergeConsoleEntries({
  luaLogs = [],
  rigEvents = [],
  interfaceLogs = [],
  filter = "all",
  clearedKeys = null,
} = {}) {
  const entries = [];
  let order = 0;

  const luaSeen = new Map();
  for (const line of luaLogs ?? []) {
    const base = `${line.time ?? ""}\u0000${line.source ?? ""}\u0000${line.level ?? ""}\u0000${line.text ?? ""}`;
    const count = (luaSeen.get(base) ?? 0) + 1;
    luaSeen.set(base, count);
    const key = luaKey(line, count);
    if (clearedKeys?.has(key)) continue;
    entries.push({
      key,
      order: order++,
      time: line.time ?? "",
      timeMs: parseTimeMs(line.time),
      category: "lua",
      sourceLabel: line.source || "lua",
      level: line.level || "info",
      text: String(line.text ?? ""),
    });
  }

  for (let i = 0; i < (rigEvents ?? []).length; i++) {
    const ev = rigEvents[i];
    const key = eventKey(ev, i);
    if (clearedKeys?.has(key)) continue;
    entries.push({
      key,
      order: order++,
      time: ev.time ?? "",
      timeMs: parseTimeMs(ev.time),
      category: "event",
      sourceLabel: ev.event || "event",
      level: "event",
      text: formatRigEventText(ev.event, ev.payload),
    });
  }

  const ifaceSeen = new Map();
  for (const line of interfaceLogs ?? []) {
    const base = `${line.time ?? ""}\u0000${line.level ?? ""}\u0000${line.text ?? ""}`;
    const count = (ifaceSeen.get(base) ?? 0) + 1;
    ifaceSeen.set(base, count);
    const key = interfaceKey(line, count);
    if (clearedKeys?.has(key)) continue;
    entries.push({
      key,
      order: order++,
      time: line.time ?? "",
      timeMs: parseTimeMs(line.time),
      category: "interface",
      sourceLabel: "interface",
      level: line.level || "info",
      text: String(line.text ?? ""),
    });
  }

  entries.sort((a, b) => a.timeMs - b.timeMs || a.order - b.order);

  const counts = { all: entries.length, lua: 0, event: 0, interface: 0 };
  for (const entry of entries) counts[entry.category]++;

  const filtered = filter === "all" ? entries : entries.filter((entry) => entry.category === filter);
  return { entries, filtered, counts };
}

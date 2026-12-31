// The workspace layout: the resizable parts of the pages whose size and
// collapsed state outlast a restart. Each area has its defaults and a
// sanitize that turns whatever was saved (or set) into a usable value,
// falling back to the default field by field. Go keeps the saved areas in
// marasi_appconfig.yaml's `workspace_layout` (workspace_layout.go);
// stores/createWorkspaceLayout.js loads, saves and resets them.
import { ARMORY_DOCK, CHECKPOINT_DOCK, DOCK, DOCK_SNAP, LEDGER_DOCK } from "./dock/dock.js";
import { clampDrawerSplit, DRAWER_SPLIT } from "../stores/ledger/state.js";

const isNumber = Number.isFinite;
const bool = (value, fallback) => (typeof value === "boolean" ? value : fallback);
const oneOf = (value, allowed, fallback) => (typeof value === "string" && allowed.includes(value) ? value : fallback);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export const LAUNCHPAD_GROUP_MODES = ["flat", "host"];
export const ENTRY_GROUP_MODES = ["none", "status", "url", "length"];

/** A side dock: its width in px and whether it is collapsed to the strip. */
function dockArea(limits, extra = {}) {
  const defaults = { width: limits.default, collapsed: false };
  const sanitizers = {};
  for (const [key, spec] of Object.entries(extra)) {
    if (Array.isArray(spec)) {
      defaults[key] = spec[0];
      sanitizers[key] = (value) => oneOf(value, spec, spec[0]);
    } else {
      defaults[key] = spec;
      sanitizers[key] = (value) => bool(value, spec);
    }
  }
  return {
    defaults,
    sanitize(raw = {}) {
      const value = {
        width: isNumber(raw.width) ? Math.round(clamp(raw.width, DOCK_SNAP, limits.max)) : defaults.width,
        collapsed: bool(raw.collapsed, defaults.collapsed),
      };
      for (const [key, clean] of Object.entries(sanitizers)) value[key] = clean(raw[key]);
      return value;
    },
  };
}

/** A bottom drawer's share of its area's height; `null` lets the page choose. */
function splitOf(raw, fallback) {
  return isNumber(raw) ? clampDrawerSplit(raw) : fallback;
}

export const WORKSPACE_AREAS = {
  ledger_dock: dockArea(LEDGER_DOCK),
  // `advanced` is the workspace's, not the dock's: whether the Launchpad
  // shows its advanced sending controls. `groupLaunchpads` and `groupEntries`
  // hold the tree's top-level and per-launchpad grouping modes.
  launchpad_dock: dockArea(DOCK, {
    autoHide: false,
    advanced: false,
    groupLaunchpads: LAUNCHPAD_GROUP_MODES,
    groupEntries: ENTRY_GROUP_MODES,
  }),
  checkpoint_dock: dockArea(CHECKPOINT_DOCK),
  armory_dock: dockArea(ARMORY_DOCK),
  logbook_dock: dockArea(LEDGER_DOCK),
  extensions_dock: dockArea(LEDGER_DOCK),
  workshop_dock: dockArea(LEDGER_DOCK),
  workshop_split: {
    defaults: { split: 0.56 },
    sanitize: (raw = {}) => ({
      split: isNumber(raw.split) ? Math.round(clamp(raw.split, 0.25, 0.78) * 1000) / 1000 : 0.56,
    }),
  },
  ledger_drawer: {
    defaults: { split: DRAWER_SPLIT.default, leftExpanded: false, rightExpanded: false },
    sanitize: (raw = {}) => ({
      split: splitOf(raw.split, DRAWER_SPLIT.default),
      leftExpanded: bool(raw.leftExpanded, false),
      rightExpanded: bool(raw.rightExpanded, false),
    }),
  },
  // null until dragged: the Armory sizes the drawer to the traffic section
  // (drawerShareOf in stores/createArmoryStore.js).
  armory_drawer: {
    defaults: { split: null },
    sanitize: (raw = {}) => ({ split: splitOf(raw.split, null) }),
  },
};

/** Whether two flat area values hold the same fields. */
export function sameArea(a, b) {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => Object.is(a[key], b[key]));
}

/** What Go saves for an area: nothing at its defaults, else its non-null fields. */
export function savedFields(value, defaults) {
  if (sameArea(value, defaults)) return {};
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v != null));
}

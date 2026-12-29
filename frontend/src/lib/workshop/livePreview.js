// Pure decision & claim-controller logic for Workshop → Rigs Live Preview:
// re-hosts the rig's single running InterfacePage / native web view into
// Workshop's preview slot (ADR 2026-12-29-workshop-rehosts-the-running-rig-interface).
import { interfaceOf } from "../extensions/interface/manifest.js";

function manifestOf(rig, sessionFiles) {
  if (rig?.manifest && typeof rig.manifest === "object") return rig.manifest;
  const raw = sessionFiles?.["manifest.json"];
  if (typeof raw === "string" && raw.trim()) {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Computes the Live Preview state for `rig`:
 * - `"none"` when no rig is selected
 * - `"no-interface"` when manifest declares no `clients["marasi-app"]`
 * - `"invalid-interface"` when `clients["marasi-app"]` has a manifest problem
 * - `"interfaces-off"` when this device disallows interfaces (iOS opt-in off)
 * - `"untrusted" | "disabled" | "error"` when the rig is not running
 * - `"ready"` when enabled and allowed; `claimable` is true only while
 *   `visible` is true and `occluded` is false.
 */
export function resolvePreviewState({
  rig = null,
  sessionFiles = null,
  interfacesAllowed = false,
  extensionInterfaces = [],
  visible = false,
  occluded = false,
} = {}) {
  if (!rig) {
    return { kind: "none", claimable: false, ui: null, detail: "", canOpenFullPage: false };
  }

  const ui = interfaceOf(manifestOf(rig, sessionFiles));
  if (!ui) {
    return { kind: "no-interface", claimable: false, ui: null, detail: "", canOpenFullPage: false };
  }
  if (ui.problem) {
    return { kind: "invalid-interface", claimable: false, ui, detail: ui.problem, canOpenFullPage: false };
  }
  if (!interfacesAllowed) {
    return { kind: "interfaces-off", claimable: false, ui, detail: "", canOpenFullPage: false };
  }
  if (rig.status === "untrusted") {
    return { kind: "untrusted", claimable: false, ui, detail: "", canOpenFullPage: false };
  }
  if (rig.status === "disabled") {
    return { kind: "disabled", claimable: false, ui, detail: "", canOpenFullPage: false };
  }
  if (rig.status === "error") {
    return { kind: "error", claimable: false, ui, detail: rig.error || "", canOpenFullPage: false };
  }

  const canOpenFullPage = Boolean(extensionInterfaces?.some((entry) => entry.id === rig.id));
  const claimable = Boolean(visible && !occluded);
  return { kind: "ready", claimable, ui, detail: "", canOpenFullPage };
}

/**
 * Manages the active `interfaceHost` claim for a single Live Preview slot,
 * avoiding redundant re-claims and guaranteeing immediate release on hide,
 * occlusion, rig switch, or unmount.
 */
export function createPreviewClaimController(hostRegistry) {
  let heldRigId = null;
  let heldElement = null;
  let release = null;

  function drop() {
    if (!release) return;
    const fn = release;
    release = null;
    heldRigId = null;
    heldElement = null;
    fn();
  }

  return {
    sync({ rigId, element, claimable }) {
      if (!claimable || !rigId || !element) {
        drop();
        return;
      }
      if (heldRigId === rigId && heldElement === element && release) return;
      drop();
      heldRigId = rigId;
      heldElement = element;
      release = hostRegistry.claim(rigId, element);
    },
    destroy() {
      drop();
    },
  };
}

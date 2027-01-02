// The sources a source exclusion can name (GLOSSARY Source), and which one a
// pair was sent from.

/** The sources the Ledger can hide, as the Hidden menu lists them. */
export const SOURCES = [
  { id: "armory", label: "Armory" },
  { id: "launchpad", label: "Launchpad" },
  { id: "rig", label: "Rigs" },
];

const NIL_UUID = "00000000-0000-0000-0000-000000000000";

/** The known sources in `list`, in SOURCES order. */
export function normalizeSources(list) {
  return SOURCES.map(({ id }) => id).filter((id) => (list ?? []).includes(id));
}

/**
 * The source of a pair with this metadata, null for ordinary captured
 * traffic. It reads the keys Marasi's own rule reads (marasi
 * db/traffic_source.go), so a live pair is judged as a read would judge it.
 */
export function sourceOf(metadata) {
  if (metadata?.armory_run_id != null) return "armory";
  if (metadata?.launchpad === true || metadata?.launchpad_id != null) return "launchpad";
  if (
    metadata?.request_builder === true ||
    (metadata?.marasi_rig_id != null && metadata.marasi_rig_id !== "" && metadata.marasi_rig_id !== NIL_UUID)
  ) {
    return "rig";
  }
  return null;
}

// Settings remembers where the researcher was: leaving for another page and
// coming back opens the same section (and, at phone width, the list or the
// section, whichever was on show), at the same scroll, with Protobuf
// Schemas' detail or add pane still open. A ?section= link still wins
// (settingsSection.js). The memory lasts while the app runs.

const blank = Object.freeze({
  // The section on show (desktop) or last opened (phone width), or null
  // for the default.
  section: null,
  // Whether a section has been opened at phone width, so a left swipe on
  // the list can return to it.
  opened: false,
  // Whether the sections list is on show (phone width) rather than the section.
  listing: true,
  // Protobuf Schemas' open schema (its name) and add pane.
  schema: null,
  adding: false,
  // The scroll of the sections list and of the section.
  listScroll: 0,
  sectionScroll: 0,
});

let memory = blank;

/** What Settings last showed. */
export const recallSettings = () => memory;

/** Remembers part of what Settings shows (any of the fields above). */
export function rememberSettings(view) {
  memory = { ...memory, ...view };
}

/** Forgets it all (tests). */
export const forgetSettings = () => {
  memory = blank;
};

/**
 * Where Settings opens from `remembered`, given the section ids it lists
 * (`ids`, the first being the default). A remembered section that is no
 * longer listed (a mobile-hidden one) opens the list at the default.
 */
export function settingsView(remembered, ids) {
  if (!remembered.section || !ids.includes(remembered.section)) {
    return { ...blank, section: ids[0] ?? null, listScroll: remembered.listScroll };
  }
  const protobuf = remembered.section === "protobuf";
  return {
    ...remembered,
    schema: protobuf ? remembered.schema : null,
    adding: protobuf && remembered.adding,
  };
}

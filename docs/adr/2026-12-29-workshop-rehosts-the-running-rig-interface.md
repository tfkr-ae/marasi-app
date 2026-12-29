# Workshop re-hosts the running Rig interface for Live Preview

Each Rig interface runs in its own native web view process (see [Each extension interface has a web view of its own](2026-12-29-each-extension-interface-has-a-web-view-of-its-own.md)) and persists state through `marasi.store` using last-write-wins writes. Rather than mounting a second native web view inside Workshop for Live Preview, `InterfacePages` keeps the rig's single mounted interface instance and hands `placement.js` the Workshop preview container whenever Live Preview is on screen, moving the view back to the full-page slot when the researcher visits the rig's rail page.

**Considered options:**

- **Mount a second, independent interface web view inside Workshop.** Rejected because two live views for the same rig double process cost, run duplicate traffic and document subscriptions, race on `marasi.store` writes, and force teardown/recreation latency when switching between Workshop and the rig's full page.

**Consequences:**

- Switching between Workshop's Live Preview and the rig's rail page is instantaneous and preserves in-memory UI state.
- Only one visible view uses `placement.js`'s see-through mode at a time, unchanged from Phase 5; editor floating popups (`.cm-tooltip`) get holes in `placement.js` so autocomplete never hides behind the native preview view.

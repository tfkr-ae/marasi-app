# Drawings and Recipes use Document attachments and keep viewports local

Drawings (`marasi-app.drawing`) and Recipes (`marasi-app.recipe`) persist in Marasi's client document store (`/documents/client/marasi-app`, see `marasi docs/adr/2026-12-27-documents-are-owner-scoped-in-path-and-sql.md` and `marasi docs/adr/2026-12-27-document-updates-use-revision-preconditions-and-metadata-events.md`) with an explicit `data_version`. Marasi caps a Document's JSON body at 5 MiB and each immutable Document attachment at 20 MiB, while multiple clients (such as desktop and a phone or tablet) can view and edit the same project at once.

To fit both limits and keep collaborative viewing conflict-free:

- **Binary and large payloads live in Document attachments.** Excalidraw's pasted images are stored as raw binary Document attachments referenced by `fileId` from the Drawing's JSON body, rather than base64 `dataURL`s inline. CyberChef Recipes keep small inputs inline in the JSON body for single-request saves, and spill any input larger than 512 KiB into a UTF-8 Document attachment (deduplicated by content so editing operations never re-uploads unchanged tabs). New attachments upload before `PUT` (which does not bump `revision`), unreferenced attachments are pruned after `PUT` succeeds, and duplicating a document copies its attachments to the new Document.
- **Excalidraw's viewport stays local.** A Drawing persists its `elements` and `viewBackgroundColor`, not `scrollX`, `scrollY`, or `zoom`. Panning or zooming on one screen is read-only: it never writes to Marasi, bumps `revision`, or conflicts with another client viewing the same Drawing at a different zoom.
- **Concurrent edits resolve inline, never silently.** Every content write and rename sends `If-Match: "<revision>"`. A `412 revision_conflict` (or a remote `document.updated` event arriving while local edits are dirty) pauses autosave and shows an inline conflict bar with **Keep mine**, **Load theirs**, and **Save mine as a copy**. If another client deletes a document that has unsaved local edits, it stays open as a detached unsaved draft (**Save as new** / **Discard**). Clean attaches auto-merge `attached` onto the latest revision on `412`, and clean renames re-apply over body-only `412`s.

## Considered options

- **Keep all CyberChef inputs inline in the JSON body (5 MiB total cap).** Simpler, but pasting a large HTTP response body or holding several multi-megabyte input tabs would fail to save even though the document store already supports 20 MiB attachments for Drawings.
- **Persist Excalidraw `scrollX`, `scrollY`, and `zoom` in `scene.appState`.** Rejected because scrolling or zooming a Drawing would trigger a `PUT`, bump `revision`, and create false edit conflicts between clients with different screen sizes.
- **Auto-fork conflicts into a new tab automatically.** Rejected in favor of an explicit inline choice so researchers decide whether to overwrite, adopt the remote version, or split into a copy without unrequested tabs accumulating.

## Consequences

- **Undo of a deleted image** still works after pruning because Excalidraw keeps the image bytes in memory for the session; the next autosave re-uploads it as a fresh attachment.
- **Lazy body loading** lists metadata on project open and fetches bodies on open (and on demand before off-page Add to Drawing, Duplicate, or Delete of an unopened tab). Because `attached` lives in the JSON body, the paperclip badge appears on a tab once its body has been loaded.
- **Unsaved-work guards** flush pending autosaves before project/connection switches, service restarts/updates, window closes, and desktop quit, prompting only when work actually failed to save, timed out, or is conflicted/detached.
- **Older API-level-1 services** that answer `404` to `/documents/client/marasi-app` fall back to in-memory-only mode with the existing in-memory warning on switch or quit.

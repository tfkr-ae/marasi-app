// The Ledger drawer's reads of the focused pair: full details (via readAhead
// + detailsCache), note, and metadata, with automatic one-shot recovery when
// the service stream reconnects (`stream.open`). Already-loaded pairs,
// settled 404s, and unsaved note edits are never refetched or clobbered.
import { writable } from "svelte/store";
import { createPairReads } from "./readAhead.js";
import { metadataText } from "./drawer.js";
import { sameID } from "./pairs.js";
import { isNotFound } from "../reconnectRead.js";

export function createLedgerDrawerReads({ store, cache, onReconnect = null }) {
  const pairReads = createPairReads({ read: store.getDetails, rowAt: store.rowAt, cache });

  let state = {
    details: undefined,
    note: undefined,
    noteFor: null,
    noteVersion: 0,
    noteStatus: "saved",
    metadata: null,
  };
  const reactive = writable(state);
  const patch = (next) => reactive.set((state = { ...state, ...next }));

  let currentPair = null;
  let currentPane = null;
  let currentNarrow = false;

  let detailsFor = null;
  let detailsSeq = 0;

  let notePairRef = null;
  let noteSeq = 0;
  let noteFailed = false;
  let noteLoading = false;

  let metadataFor = null;
  let metadataSeq = 0;
  let metadataFailed = false;
  let metadataLoading = false;

  let destroyed = false;

  function applyDetailsResult(pairRow, id, row) {
    const next = { details: row };
    // GET /traffic/{id} already includes the pair's note, so a pair
    // without has_note avoids a redundant GET /notes/{id} round trip.
    // Pairs with has_note == 1 load through reloadNote (store.getNote).
    // Never substitute "" when the details read itself failed, and never
    // clobber a note string already loaded or being edited.
    if (sameID(state.noteFor, id) && typeof state.note !== "string" && pairRow.Metadata?.has_note != 1) {
      if (row) {
        next.note = row.Note ?? "";
        noteFailed = false;
        noteLoading = false;
      } else {
        next.note = null;
        noteLoading = false;
      }
    }
    patch(next);
  }

  async function loadDetails(pairRow) {
    const id = pairRow.ID;
    if (sameID(detailsFor, id)) return;
    detailsFor = id;
    const seq = ++detailsSeq;
    const read = pairReads.show(pairRow);
    if (!(read instanceof Promise)) {
      const next = { details: read };
      if (sameID(state.noteFor, id) && typeof state.note !== "string" && read.Note !== undefined) {
        next.note = read.Note ?? "";
        noteFailed = false;
        noteLoading = false;
      }
      patch(next);
      return;
    }
    patch({ details: undefined });
    const row = await read;
    if (destroyed || seq !== detailsSeq || row === undefined || !sameID(detailsFor, id)) return;
    applyDetailsResult(pairRow, id, row);
  }

  async function reloadNote(row, { retry = false } = {}) {
    const id = row.ID;
    const samePair = sameID(state.noteFor, id);
    const editing = () => (currentNarrow || currentPane === "note") && sameID(state.noteFor, id) && typeof state.note === "string";
    if (editing() && state.noteStatus !== "saved") return;
    if (retry && typeof state.note === "string") return;

    const next = { noteFor: id };
    if (!samePair) {
      next.note = undefined;
      next.noteStatus = "saved";
      noteFailed = false;
      noteLoading = false;
    } else if (retry) {
      next.note = undefined;
      noteFailed = false;
    }
    patch(next);

    // On initial selection of a pair without a note, loadDetails already
    // fetches the note in the single GET /traffic/{id} call — skip the
    // extra GET /notes/{id} round trip.
    if (!samePair && !retry && row.Metadata?.has_note != 1) {
      if (sameID(state.details?.Request?.ID, id)) {
        patch({ note: state.details.Note ?? "" });
        noteFailed = false;
      } else if (sameID(detailsFor, id) && state.details === null) {
        patch({ note: null });
      }
      return;
    }

    const seq = ++noteSeq;
    noteLoading = true;
    noteFailed = false;
    let text;
    try {
      text = (await store.getNote(id)) ?? "";
    } catch (error) {
      console.error("Reading the note failed:", error);
      if (destroyed || seq !== noteSeq || !sameID(state.noteFor, id)) return;
      noteLoading = false;
      if (typeof state.note !== "string") {
        noteFailed = !isNotFound(error);
        patch({ note: null });
      }
      return;
    }
    if (destroyed || seq !== noteSeq || !sameID(state.noteFor, id)) return;
    noteLoading = false;
    noteFailed = false;
    if (!editing()) patch({ note: text });
    else if (state.noteStatus === "saved" && text !== state.note) {
      patch({ note: text, noteVersion: state.noteVersion + 1 });
    }
  }

  async function loadMetadata(row, { force = false } = {}) {
    if (!force && metadataFor === row) return;
    const moved = !sameID(metadataFor?.ID, row.ID);
    metadataFor = row;
    metadataFailed = false;
    metadataLoading = true;
    const seq = ++metadataSeq;
    if (moved || force) patch({ metadata: null });
    try {
      const value = await store.getMetadata(row.ID);
      if (destroyed || seq !== metadataSeq || metadataFor !== row) return;
      metadataLoading = false;
      metadataFailed = false;
      patch({ metadata: metadataText(value) });
    } catch (error) {
      console.error("Reading the metadata failed:", error);
      if (destroyed || seq !== metadataSeq || metadataFor !== row) return;
      metadataLoading = false;
      metadataFailed = !isNotFound(error);
      patch({ metadata: metadataText({}) });
    }
  }

  function sync({ pair, pane, isNarrow }) {
    if (destroyed) return;
    currentPane = pane;
    currentNarrow = Boolean(isNarrow);
    if (!currentNarrow && currentPane !== "note" && state.noteStatus !== "saved") {
      patch({ noteStatus: "saved" });
    }
    currentPair = pair;
    if (!pair) return;

    loadDetails(pair);
    if (pair !== notePairRef) {
      notePairRef = pair;
      reloadNote(pair);
    }
    if (currentPane === "metadata" || currentNarrow) {
      loadMetadata(pair);
    } else {
      metadataFor = null;
      metadataFailed = false;
      metadataLoading = false;
      metadataSeq++;
    }
  }

  function retryOnReconnect() {
    if (destroyed || !currentPair) return;
    const pairRow = currentPair;
    const id = pairRow.ID;

    let retryingDetails = false;
    const retryRead = pairReads.retry(pairRow);
    if (retryRead) {
      retryingDetails = true;
      const seq = ++detailsSeq;
      const resetNote =
        sameID(state.noteFor, id) &&
        typeof state.note !== "string" &&
        state.noteStatus === "saved" &&
        pairRow.Metadata?.has_note != 1;
      patch({ details: undefined, ...(resetNote ? { note: undefined } : {}) });
      retryRead.then((row) => {
        if (destroyed || seq !== detailsSeq || row === undefined || !sameID(detailsFor, id)) return;
        applyDetailsResult(pairRow, id, row);
      });
    }

    if (
      sameID(state.noteFor, id) &&
      typeof state.note !== "string" &&
      state.noteStatus === "saved" &&
      (noteFailed || noteLoading)
    ) {
      if (!(retryingDetails && pairRow.Metadata?.has_note != 1)) {
        reloadNote(pairRow, { retry: true });
      }
    }

    if ((currentPane === "metadata" || currentNarrow) && (metadataFailed || metadataLoading)) {
      loadMetadata(pairRow, { force: true });
    }
  }

  const stopReconnect = onReconnect ? onReconnect(retryOnReconnect) : null;

  return {
    subscribe: reactive.subscribe,
    sync,
    setNoteEdit(id, text) {
      if (!destroyed && sameID(id, state.noteFor)) patch({ note: text });
    },
    setNoteStatus(status) {
      if (!destroyed && state.noteStatus !== status) patch({ noteStatus: status });
    },
    retryOnReconnect,
    destroy() {
      destroyed = true;
      detailsSeq++;
      noteSeq++;
      metadataSeq++;
      pairReads.stop();
      stopReconnect?.();
    },
  };
}

// The Ledger drawer's memory of recent pairs, so stepping back and forth
// between them is instant: each pair's full read and the prettified text the
// drawer made of it, bounded by pairs and by size, least recently shown out
// first. A pair whose row object changed (a live response, a new note) is
// read again.

const MAX_PAIRS = 24;
const MAX_SIZE = 8 * 1024 * 1024;

const readSize = ({ Request, Response }) =>
  (Request?.Raw?.length ?? 0) + (Response?.Raw?.length ?? 0) + (Response?.RawBytes?.byteLength ?? 0);

// A text shown from its own string holds it once; an editor document beside
// it holds the lines again.
const textSize = ({ text, doc }) => text.length + (doc === text ? 0 : doc.length);

export function createDetailsCache({ maxPairs = MAX_PAIRS, maxSize = MAX_SIZE } = {}) {
  const pairs = new Map(); // id -> { row, details, size, texts: { [part]: { raw, value, size } } }
  let size = 0;

  function drop(key) {
    size -= pairs.get(key)?.size ?? 0;
    pairs.delete(key);
  }
  function trim() {
    while (pairs.size > maxPairs || size > maxSize) drop(pairs.keys().next().value);
  }

  return {
    /** Whether the pair's read for this `row` is kept. Unlike `get`, it doesn't count as showing it. */
    has: (id, row) => pairs.get(String(id))?.row === row,

    /** The pair's read, or null when it has none for this `row`. */
    get(id, row) {
      const key = String(id);
      const entry = pairs.get(key);
      if (!entry) return null;
      if (entry.row !== row) {
        drop(key);
        return null;
      }
      pairs.delete(key);
      pairs.set(key, entry);
      return entry.details;
    },

    /** Keeps the pair's read, unless it would take over half the room. */
    set(id, row, details) {
      const key = String(id);
      drop(key);
      const entry = { row, details, size: readSize(details), texts: {} };
      if (entry.size > maxSize / 2) return;
      pairs.set(key, entry);
      size += entry.size;
      trim();
    },

    /**
     * Where `createShownText` keeps the prettified `part` ("request" or
     * "response") of a pair: with its read, for as long as that is kept.
     */
    kept(id, part) {
      const key = String(id);
      return {
        get(raw) {
          const text = pairs.get(key)?.texts[part];
          return text?.raw === raw ? text.value : undefined;
        },
        set(raw, value) {
          const entry = pairs.get(key);
          if (!entry) return;
          const added = textSize(value) - (entry.texts[part]?.size ?? 0);
          if (entry.size + added > maxSize / 2) return;
          entry.texts[part] = { raw, value, size: textSize(value) };
          entry.size += added;
          size += added;
          trim();
        },
      };
    },

    /** What the kept pairs take, in characters and bytes. */
    get size() {
      return size;
    },
  };
}

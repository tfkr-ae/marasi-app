// Settings → Limits: the instance machine's size and storage limits (Marasi's
// machine settings), how each reads and what a researcher may type for it.
// Sizes are always in MB (1024-based, as the rest of the app writes them):
// 2048 is 2 GB.

const MB = 1024 * 1024;

// `key` is the field's path in GET /service/settings. A `count` is a plain
// number; `unlimited` marks the one whose 0 means no limit.
export const LIMIT_GROUPS = Object.freeze([
  {
    name: "Traffic",
    limits: [
      { key: "body_threshold", name: "Body size", hint: "Larger bodies can't be held or edited, and are stored up to this size" },
      { key: "websocket_max_message_size", name: "WebSocket message", hint: "For new connections" },
      { key: "stream_max_message_size", name: "Stream message", hint: "For new streamed pairs" },
    ],
  },
  {
    name: "Saved data",
    limits: [
      { key: "documents.max_body_bytes", name: "Document", hint: "Largest single document" },
      { key: "documents.max_attachment_bytes", name: "Attachment", hint: "Largest single attachment" },
      { key: "documents.rig_quota_bytes", name: "Storage per rig", hint: "In each project" },
      { key: "documents.rig_max_count", name: "Documents per rig", hint: "In each project", count: true },
      { key: "documents.client_quota_bytes", name: "Storage per client", hint: "In each project, such as this app's drawings and recipes", unlimited: true },
    ],
  },
]);

/** The value at a limit's `key` in one of the snapshot's objects. */
export const limitAt = (settings, key) => key.split(".").reduce((at, part) => at?.[part], settings) ?? 0;

/** The PUT /service/settings body that sets one limit. */
export const limitUpdate = (key, value) => key.split(".").reduceRight((inner, part) => ({ [part]: inner }), value);

// Up to 3 decimals; a smaller size, which only the CLI would set, keeps 2 digits.
const inMB = (bytes) => {
  const size = bytes / MB;
  return Number(size < 0.001 ? size.toPrecision(2) : size.toFixed(3));
};

/** A limit's value as its field shows it: a count, or a size in MB. No limit is "". */
export function limitField(limit, value) {
  if (limit.unlimited && value === 0) return "";
  return String(limit.count ? value : inMB(value));
}

/** A limit's value in words: "64 MB", "1000" or "Unlimited". */
export function limitText(limit, value) {
  const field = limitField(limit, value);
  if (field === "") return "Unlimited";
  return limit.count ? field : `${field} MB`;
}

/**
 * What was typed for a limit, as { value } to save or { error } to show.
 * Nothing typed is 0, which Marasi reads as the default.
 */
export function parseLimit(limit, text) {
  const typed = text.trim();
  if (typed === "") return { value: 0 };
  if (limit.count && !/^\d+$/.test(typed)) return { error: "Enter a whole number" };
  if (!/^(\d+\.?\d*|\.\d+)$/.test(typed)) return { error: "Enter a number of MB" };
  const value = limit.count ? Number(typed) : Math.round(Number(typed) * MB);
  if (value < 1) return limit.unlimited ? { value: 0 } : { error: "Must be more than 0" };
  if (!Number.isSafeInteger(value)) return { error: "Too large" };
  return { value };
}

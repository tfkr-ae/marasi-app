// What an interface gives the app to open or save under, made safe to show:
// a link's address and a file's name. Plain functions.

// Longer ones would be refused by a browser or Windows, or be a file's worth
// of data.
const MAX_ADDRESS = 8192;
const MAX_NAME = 200;

/**
 * `text` as the address a browser would go to, or null when it isn't a whole
 * http or https one. It is all ASCII: another script's letters in the host
 * show as `xn--…`, and anything that could turn the text around is escaped.
 */
export function webAddress(text) {
  // No base: one that is relative would lead to the app itself.
  if (typeof text !== "string" || !/^\s*https?:\/\//i.test(text) || !URL.canParse(text)) return null;
  const { href, protocol } = new URL(text);
  return /^https?:$/.test(protocol) && href.length <= MAX_ADDRESS ? href : null;
}

/** webAddress's answer in parts: `{before, host, after}`, so that a name before an @ doesn't pass for the host. */
export function splitAddress(address) {
  const { protocol, username, password, host } = new URL(address);
  const before = `${protocol}//${username || password ? `${username}${password && `:${password}`}@` : ""}`;
  return { before, host, after: address.slice(before.length + host.length) };
}

/** `name` as a file name for the save dialog: no folders, no hidden file, nothing that shows as something else. */
export function fileNameOf(name) {
  const safe = name
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f/\\:*?"<>|]/g, "_")
    .replace(/^[.\s]+|[.\s]+$/g, "");
  const dot = safe.lastIndexOf(".");
  const ending = dot > 0 && safe.length - dot <= 20 ? safe.slice(dot) : "";
  return safe.length > MAX_NAME ? safe.slice(0, MAX_NAME - ending.length) + ending : safe || "file";
}

// An error the frontend acts on carries a code in its text, since the text
// is all Wails passes on: "<what>: <code>: <cause>", or
// "<what>: <code> (<id>, <id>): <cause>" when the service names ids. The Go
// side builds them with codedError (coded_error.go: cli_missing,
// instance_outdated, chrome_launch_failed, chrome_profile_in_use,
// chrome_profile_invalid; chrome.go: listener_inactive, listener_loopback);
// the service client's ServiceError uses the same text for the service's
// refusals (lib/service/errors.js).

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The ids `code` names in `error`'s text, [] for a code without ids, or
 * null when the error does not carry `code`.
 */
export function codeIDs(error, code) {
  const match = new RegExp(`\\b${escape(code)}(?: \\(([^)]*)\\)|:)`).exec(String(error ?? ""));
  if (!match) return null;
  return (match[1] ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
}

/**
 * The cause after `code` in `error`'s text ("<what>: <code>[ (<ids>)]:
 * <cause>"), or null when the error does not carry `code`.
 */
export function codeCause(error, code) {
  const match = new RegExp(`\\b${escape(code)}(?: \\([^)]*\\))?: ([\\s\\S]*)$`).exec(String(error ?? ""));
  return match ? match[1] : null;
}

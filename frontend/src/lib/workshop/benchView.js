// Pure view helpers for Workshop Bench: snippet filtering, run result
// formatting, active/pending hook matching, and split ratio clamping.

/** Filters snippets by kind (`"all" | "script" | "hook"`) and search text. */
export function filterSnippets(snippets, { search = "", kind = "all" } = {}) {
  const q = String(search ?? "").trim().toLowerCase();
  return (snippets ?? []).filter((snippet) => {
    if (kind !== "all" && snippet.kind !== kind) return false;
    if (!q) return true;
    return `${snippet.name ?? ""} ${snippet.kind ?? ""}`.toLowerCase().includes(q);
  });
}

/** Pretty-prints a script run's return value as JSON, or "" for nil/null. */
export function formatRunResult(result) {
  if (result === null || result === undefined) return "";
  try {
    return JSON.stringify(result, null, 2);
  } catch {
    return String(result);
  }
}

/** Whether `snippet` is the currently attached Bench hook on the open project. */
export function isSnippetAttached(snippet, hook) {
  return Boolean(
    snippet &&
      hook?.status === "attached" &&
      hook.snippetId &&
      hook.snippetId === snippet.id &&
      (hook.scope || "project") === (snippet.scope || "project"),
  );
}

/** Whether `snippet` is the open project's untrusted pending Bench hook. */
export function isSnippetPending(snippet, hook) {
  return Boolean(
    snippet &&
      hook?.status === "untrusted_pending" &&
      hook.snippetId &&
      hook.snippetId === snippet.id &&
      (hook.scope || "project") === (snippet.scope || "project"),
  );
}

/** Clamps the horizontal Editor | Output split share. */
export function clampWorkshopSplit(ratio) {
  const value = Number.isFinite(ratio) ? ratio : 0.56;
  return Math.round(Math.min(0.78, Math.max(0.25, value)) * 1000) / 1000;
}

/**
 * Handles ArrowLeft / ArrowRight / Home / End navigation on a horizontal
 * WAI-ARIA `role="tablist"`, selecting the target tab and moving focus to it.
 */
export function handleTablistKeydown(event, keys, activeKey, onSelect) {
  if (!keys?.length) return;
  const idx = Math.max(0, keys.indexOf(activeKey));
  let nextIdx = -1;
  if (event.key === "ArrowRight") nextIdx = (idx + 1) % keys.length;
  else if (event.key === "ArrowLeft") nextIdx = (idx - 1 + keys.length) % keys.length;
  else if (event.key === "Home") nextIdx = 0;
  else if (event.key === "End") nextIdx = keys.length - 1;
  if (nextIdx < 0 || nextIdx === idx) return;
  event.preventDefault();
  onSelect(keys[nextIdx]);
  const list = event.currentTarget?.closest?.('[role="tablist"]');
  const tabs = list ? [...list.querySelectorAll('[role="tab"]')] : [];
  tabs[nextIdx]?.focus?.();
}

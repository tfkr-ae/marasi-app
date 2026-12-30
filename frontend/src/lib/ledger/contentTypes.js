// The content-type exclusion as the Ledger's Hidden menu edits it. An
// exclusion value is an exact type ("text/css") or a whole major type
// ("image/*"), normalised as Marasi does. A pair with no content type (still
// waiting for its response) is never hidden.
//
// Plain module: no Svelte or Wails dependencies, so tests load it directly.

/** `value` lowercased, without parameters or surrounding space. */
export function normalizeContentType(value) {
  return (value ?? "").split(";")[0].trim().toLowerCase();
}

/** "image" for "image/png" and "image/*". */
function majorOf(contentType) {
  return contentType.split("/")[0];
}

/**
 * The exclusion value that hides `contentType`: the type itself, or its
 * `major/*`. null when the exclusion lets it through.
 */
export function hiddenBy(contentType, exclusion) {
  const type = normalizeContentType(contentType);
  if (type === "") return null;
  if (exclusion.includes(type)) return type;
  const wildcard = majorOf(type) + "/*";
  return exclusion.includes(wildcard) ? wildcard : null;
}

/**
 * The Hidden menu's group chips, in menu order. A group that is a whole
 * major type stores `major/*`; the others store their own exact types. A
 * type belongs to at most one group. "" (no response yet) is in none.
 * `suffix` also claims unlisted types with that structured-syntax suffix,
 * such as application/vnd.api+json.
 */
export const CONTENT_TYPE_GROUPS = [
  { label: "HTML", types: ["text/html", "application/xhtml+xml"] },
  {
    label: "JSON / XML",
    types: [
      "application/json", "application/problem+json", "application/ld+json", "application/vnd.api+json",
      "application/hal+json", "application/manifest+json", "application/xml", "text/xml",
      "application/rss+xml", "application/atom+xml", "application/vnd.apple.installer+xml",
      "application/vnd.mozilla.xul+xml",
    ],
    suffixes: ["+json", "+xml"],
  },
  { label: "Text", types: ["text/plain", "text/event-stream", "text/csv", "text/markdown"] },
  { label: "Forms", types: ["application/x-www-form-urlencoded", "multipart/*"] },
  {
    label: "Protobuf / gRPC",
    types: [
      "application/x-protobuf", "application/protobuf", "application/vnd.google.protobuf",
      "application/grpc", "application/grpc+proto", "application/grpc-web", "application/grpc-web+proto",
      "application/grpc-web-text", "application/grpc-web-text+proto",
    ],
    suffixes: ["+proto"],
  },
  {
    label: "Scripts",
    types: ["application/javascript", "text/javascript", "application/x-javascript", "application/ecmascript", "text/ecmascript"],
  },
  { label: "Styles", types: ["text/css"] },
  { label: "Images", types: ["image/*"] },
  {
    label: "Fonts",
    types: ["font/*", "application/vnd.ms-fontobject", "application/x-font-ttf", "application/x-font-woff"],
  },
  { label: "Audio", types: ["audio/*"] },
  { label: "Video", types: ["video/*"] },
  {
    label: "Documents",
    types: [
      "application/pdf", "application/rtf", "application/msword", "application/vnd.ms-excel",
      "application/vnd.ms-powerpoint", "application/vnd.oasis.opendocument.presentation",
      "application/vnd.oasis.opendocument.spreadsheet", "application/vnd.oasis.opendocument.text",
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/epub+zip", "application/vnd.amazon.ebook", "application/x-abiword",
      "application/vnd.visio", "text/calendar", "text/vcard",
    ],
  },
  { label: "Binary", types: ["application/octet-stream", "binary/octet-stream", "application/wasm"] },
  {
    label: "Archives",
    types: [
      "application/zip", "application/gzip", "application/x-tar", "application/x-7z-compressed",
      "application/x-rar-compressed", "application/x-bzip", "application/x-bzip2",
      "application/x-shockwave-flash", "application/x-cdf", "application/x-csh",
    ],
  },
];

const isWildcard = (value) => value.endsWith("/*");

/** True when the group value `value` (exact or major/*) covers `contentType`. */
function covers(value, contentType) {
  return isWildcard(value) ? majorOf(contentType) === majorOf(value) : value === contentType;
}

/**
 * The group a content type belongs to, or undefined: the group listing it
 * or its major type, else the group claiming its suffix.
 */
export function groupOf(contentType) {
  const type = normalizeContentType(contentType);
  return (
    CONTENT_TYPE_GROUPS.find((g) => g.types.some((value) => covers(value, type))) ??
    CONTENT_TYPE_GROUPS.find((g) => g.suffixes?.some((sfx) => type.endsWith(sfx)))
  );
}

/**
 * The group's values: its own, plus the `seen` types it claims only by
 * suffix, since the exclusion can't name a suffix.
 */
function membersOf(group, seen) {
  const extra = seen.map(normalizeContentType).filter(
    (type) => !group.types.some((g) => covers(g, type)) && groupOf(type) === group,
  );
  return [...group.types, ...new Set(extra)];
}

/** True when the exclusion hides the group value: itself, or its major/*. */
function valueHidden(value, exclusion) {
  return exclusion.includes(value) || exclusion.includes(majorOf(value) + "/*");
}

/**
 * "shown", "hidden" or "partial": how much of the group the exclusion
 * hides. A major-type group with only some of its subtypes hidden is
 * partial. `seen` is the project's content types, so the group also counts
 * the ones it claims by suffix.
 */
export function groupState(group, exclusion, seen = []) {
  const members = membersOf(group, seen);
  const hidden = members.filter((value) => valueHidden(value, exclusion)).length;
  if (hidden === members.length) return "hidden";
  const someSubtypes = exclusion.some(
    (value) => !isWildcard(value) && group.types.some((g) => isWildcard(g) && covers(g, value)),
  );
  return hidden > 0 || someSubtypes ? "partial" : "shown";
}

/** True when `value` is hidden only by a broader `major/*` not owned by `group`. */
function broadWildcardFor(group, value, exclusion) {
  if (isWildcard(value)) return null;
  const wildcard = majorOf(value) + "/*";
  if (group.types.includes(wildcard)) return null;
  return exclusion.includes(wildcard) ? wildcard : null;
}

/**
 * If every member of `group` is covered by a broader `major/*` wildcard in
 * `exclusion` (not owned by `group`), returns the unique wildcard(s) hiding it;
 * otherwise returns null. When non-null, toggling the group cannot reveal any
 * of its types.
 */
export function groupBlockedBy(group, exclusion, seen = []) {
  const members = membersOf(group, seen);
  const wildcards = new Set();
  for (const value of members) {
    const w = broadWildcardFor(group, value, exclusion);
    if (!w) return null;
    wildcards.add(w);
  }
  return wildcards.size ? [...wildcards] : null;
}

/**
 * Returns the exclusion with the group toggled: a fully shown group is
 * hidden, and a partly or fully hidden group is shown, dropping its values,
 * the subtypes its major/* values cover and the `seen` types it claims by
 * suffix. If every member is hidden by a broader `major/*` wildcard not owned
 * by the group, returns `exclusion` unchanged; if only some members are
 * covered by such a wildcard, toggles the remaining controllable members.
 */
export function toggleGroup(group, exclusion, seen = []) {
  const members = membersOf(group, seen);
  if (groupBlockedBy(group, exclusion, seen)) return exclusion;
  if (groupState(group, exclusion, seen) === "shown") {
    return [...exclusion, ...members.filter((value) => !exclusion.includes(value))];
  }
  const shown = exclusion.filter((value) => !members.some((g) => covers(g, value)) && groupOf(value) !== group);
  // If nothing owned by the group could be removed (e.g. HTML has text/html
  // covered by text/* while application/xhtml+xml is still shown), hide the
  // remaining unhidden members so the chip still has a clear action.
  if (shown.length === exclusion.length) {
    const toAdd = members.filter((value) => !valueHidden(value, exclusion));
    return toAdd.length ? [...exclusion, ...toAdd] : exclusion;
  }
  return shown;
}

/**
 * Returns the exclusion with every group and every `seen` type hidden, so
 * one group can then be shown on its own. It names each value: a broader
 * major/* such as text/* would keep the exact groups under it from being
 * shown again. Returns `exclusion` itself when it already hides them all.
 */
export function hideAll(exclusion, seen = []) {
  const next = [...exclusion];
  for (const value of [...CONTENT_TYPE_GROUPS.flatMap((g) => g.types), ...seen.map(normalizeContentType)]) {
    if (value && !valueHidden(value, next)) next.push(value);
  }
  return next.length === exclusion.length ? exclusion : next;
}

/**
 * Returns the exclusion with the exact type hidden or shown. A type hidden
 * through its major/* stays hidden: the exclusion has no "except".
 */
export function toggleType(contentType, exclusion) {
  if (exclusion.includes(contentType)) return exclusion.filter((t) => t !== contentType);
  if (hiddenBy(contentType, exclusion)) return exclusion;
  return [...exclusion, contentType];
}

/** How the Hidden menu names a content type. */
export function typeLabel(contentType) {
  return contentType === "" ? "(no response)" : contentType;
}

/** True when `value`, normalised, is an exclusion value: type/subtype or type/*. */
export function isExclusionValue(value) {
  return /^[\w.+-]+\/(?:[\w.+-]+|\*)$/.test(normalizeContentType(value));
}

/**
 * Splits the project's content types into the Hidden menu's lists.
 *
 * `counts` is CountContentTypes' `Counts`. `find` filters by type, group
 * label or row label, ignoring case. Returns:
 * - shown: counted types the exclusion lets through, most pairs first; the
 *   no-response row ("") is always among them;
 * - hidden: counted types the exclusion hides, most pairs first;
 * - idle: exclusion values that hide no counted type, alphabetical;
 * - addable: `find`, normalised, when it is a type or major/* in no list.
 * Each entry is { contentType, count, group, hiddenBy }.
 */
export function typeLists(counts, exclusion, find = "") {
  const needle = find.trim().toLowerCase();
  const countOf = new Map([["", 0]]);
  for (const c of counts ?? []) {
    const type = normalizeContentType(c.ContentType);
    countOf.set(type, (countOf.get(type) ?? 0) + c.Count);
  }
  const entry = (contentType) => ({
    contentType,
    count: countOf.get(contentType) ?? 0,
    group: groupOf(contentType)?.label,
    hiddenBy: hiddenBy(contentType, exclusion),
  });
  const matches = (e) =>
    !needle ||
    [e.contentType, typeLabel(e.contentType), e.group ?? ""].some((s) => s.toLowerCase().includes(needle));
  const byCount = (a, b) => b.count - a.count || a.contentType.localeCompare(b.contentType);

  const counted = [...countOf.keys()].map(entry);
  const shown = counted.filter((e) => !e.hiddenBy && matches(e)).sort(byCount);
  const hidden = counted.filter((e) => e.hiddenBy && matches(e)).sort(byCount);
  const used = new Set(counted.map((e) => e.hiddenBy));
  const idle = [...new Set(exclusion)]
    .filter((value) => !used.has(value))
    .map((value) => ({ contentType: value, count: 0, group: groupOf(value)?.label, hiddenBy: value }))
    .filter(matches)
    .sort((a, b) => a.contentType.localeCompare(b.contentType));

  const candidate = normalizeContentType(needle);
  const known = countOf.has(candidate) || exclusion.includes(candidate);
  const addable = isExclusionValue(candidate) && !known ? candidate : null;
  return { shown, hidden, idle, addable };
}

/**
 * The exclusion as Settings → Hidden lists it, filtered by `find`.
 *
 * `find` matches a value or its group label, ignoring case. Returns:
 * - groups: [{ label, types }] in menu order with "Other" last, each
 *   group's values sorted; empty groups are left out;
 * - shown: how many values the groups list;
 * - exists: `find`, normalised, is already in the exclusion;
 * - addable: `find`, normalised, when it is a type or major/* not yet in it.
 */
export function exclusionGroups(exclusion, find = "") {
  const needle = find.trim().toLowerCase();
  const byLabel = new Map([...CONTENT_TYPE_GROUPS.map((g) => [g.label, []]), ["Other", []]]);
  for (const value of [...new Set(exclusion)].sort()) {
    const label = groupOf(value)?.label ?? "Other";
    if (!needle || value.includes(needle) || label.toLowerCase().includes(needle)) byLabel.get(label).push(value);
  }
  const groups = [...byLabel].filter(([, types]) => types.length).map(([label, types]) => ({ label, types }));
  const candidate = normalizeContentType(needle);
  const exists = exclusion.includes(candidate);
  return {
    groups,
    shown: groups.reduce((n, g) => n + g.types.length, 0),
    exists,
    addable: isExclusionValue(candidate) && !exists ? candidate : null,
  };
}

// The Extensions item of a row menu, as data in the shape of the Ledger's
// (ledger/rowMenu.js): every action the running extensions offer on what the
// menu is for, under a heading per extension. Choosing one gives
// { type: "extension", extension, action }, which runExtensionAction
// (actions.js) runs. Plain functions, so they load under node.

/** The most items one run takes, as Marasi sets it. */
export const MAX_ITEMS = 1000;
export const TOO_MANY = `Up to ${MAX_ITEMS.toLocaleString("en-US")} at a time`;

/** What the Logbook calls a record, as an action's `on`. */
export const RECORD_ON = { finding: "finding", testCase: "test_case" };

/** `[{ extension: { id, name, digest }, action }]` for each action on `type`, by extension. */
export const actionsOn = (extensions, type) =>
  extensions.flatMap(({ actions, ...extension }) => actions.filter((action) => action.on === type).map((action) => ({ extension, action })));

/**
 * The menu's Extensions item, in a list: none when no extension offers an
 * action on `type` ("pair", "finding" or "test_case"). `count` is how many
 * items the menu acts on, null while unknown; `off` is why none can run.
 */
export function extensionItems(extensions, type, { count = 1, off = null } = {}) {
  const sub = extensions.flatMap((offering) => {
    const mine = actionsOn([offering], type);
    if (!mine.length) return [];
    return [
      { heading: offering.name },
      ...mine.map(({ extension, action }) => ({
        id: `ext-${extension.id}-${action.id}`,
        label: action.label,
        title: action.label,
        icon: "puzzle",
        action: { type: "extension", extension, action },
      })),
    ];
  });
  if (!sub.length) return [];
  const hint = off ?? (count > MAX_ITEMS ? TOO_MANY : null);
  return [{ id: "extensions", label: "Extensions", icon: "puzzle", ...(hint ? { disabled: true, hint } : {}), sub }];
}

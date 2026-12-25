// Test helpers shared by the Launchpad menu tests. Not imported by the app.

// Findings and test cases, each with the pair IDs it links as Requests.
export const findings = [
  { ID: 1, Title: "Login bypass", Severity: "High", Requests: ["a", "b"] },
  { ID: 2, Title: "Open redirect", Severity: "Low", Requests: ["b"] },
  { ID: 3, Title: "", Severity: "Info", Requests: [] },
];
export const testCases = [{ ID: 7, Title: "Auth checks", Requests: ["c"] }];

// The item with this id, anywhere in the menu.
export function item(items, id) {
  for (const it of items) {
    if (!it || it === "sep" || it.heading) continue;
    if (it.id === id) return it;
    const found = it.sub && item(it.sub, id);
    if (found) return found;
  }
  return null;
}

// The ids of the menu's top-level items and dividers, in order.
export const shape = (items) => items.map((it) => (it === "sep" ? "sep" : it.heading ? `#${it.heading}` : it.id));

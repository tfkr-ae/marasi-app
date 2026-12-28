// What an extension's manifest says of its interface, in clients["marasi-app"].
// Marasi doesn't read `clients`, so the app checks it here.

/** The app's entry in a manifest's `clients`. */
const CLIENT = "marasi-app";
/** The newest SDK version this app has. Within a version, changes only add. */
const SDK_VERSION = 1;
const NEWER_APP = "Needs a newer Marasi App";

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const isBoolean = (value) => value === undefined || typeof value === "boolean";
const isName = (value) => value === undefined || (typeof value === "string" && value.trim() !== "");
const isPage = (value) => typeof value === "string" && /^assets\/.+\.html?$/i.test(value) && !value.split("/").some((part) => ["", ".", ".."].includes(part));

// What is wrong with the entry, "" for nothing.
function problemOf(app) {
  if (!isObject(app)) return `clients.${CLIENT} isn't an object`;
  if (app.ui === undefined) return "ui is missing";
  if (!isPage(app.ui)) return "ui isn't an HTML file under assets/";
  if (app.sdk === undefined) return "sdk is missing";
  if (!isBoolean(app.styles)) return "styles isn't true or false";
  if (!isBoolean(app.background)) return "background isn't true or false";
  if (app.rail !== undefined && !isObject(app.rail)) return "rail isn't an object";
  if (!isName(app.rail?.label)) return "rail.label isn't a name";
  if (!isName(app.rail?.icon)) return "rail.icon isn't an icon name";
  return "";
}

/**
 * The interface `manifest` declares, or null for none:
 * `{problem, ui, styles, background, label, icon}`. With a `problem`, in
 * words, it has nothing else and can't be opened. `icon` is "" for none.
 */
export function interfaceOf(manifest) {
  const app = manifest?.clients?.[CLIENT];
  if (app === undefined || (isObject(app) && !Object.keys(app).length)) return null;
  // Another version may bring fields this app can't judge.
  const versioned = isObject(app) && app.sdk !== undefined;
  if (versioned && !(Number.isInteger(app.sdk) && app.sdk > 0)) return { problem: "Interface: sdk isn't a version number" };
  if (versioned && app.sdk > SDK_VERSION) return { problem: NEWER_APP };
  const problem = problemOf(app);
  if (problem) return { problem: `Interface: ${problem}` };
  return {
    problem: "",
    ui: app.ui,
    styles: app.styles ?? true,
    background: app.background ?? false,
    label: app.rail?.label?.trim() ?? manifest.name,
    icon: app.rail?.icon?.trim() ?? "",
  };
}

/** `interfaceOf(manifest)`, or null when this app can't open it. */
export function openableInterface(manifest) {
  const found = interfaceOf(manifest);
  return found && !found.problem ? found : null;
}

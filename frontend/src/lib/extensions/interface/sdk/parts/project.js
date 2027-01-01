// The project's data, under the Lua API's names: each method is the bridge's
// operation of the same name (../../parts/), which checks what it is given.

const METHODS = {
  documents: ["list", "get", "batch_get", "create", "update", "rename", "delete", "list_attachments", "get_attachment", "create_attachment", "delete_attachment"],
  settings: ["get"],
  traffic: ["list", "get", "count", "get_metadata", "get_note", "set_highlight", "set_metadata", "set_note"],
  logbook: [
    ...["finding", "test_case"].flatMap((kind) => [`list_${kind}s`, ...["get", "create", "update", "delete", "link", "unlink"].map((verb) => `${verb}_${kind}`), `create_${kind}_artifact`]),
    "list_finding_retests",
    ...["get", "create", "update", "delete", "link", "unlink"].map((verb) => `${verb}_finding_retest`),
    "get_artifact",
    "delete_artifact",
  ],
  launchpad: ["list", "get", "create", "update", "delete", "link", "unlink", "rename_entry", "move_entries"],
  scope: ["rules", "check", "default_policy", "enabled"],
  waypoints: ["list", "text", "resolve", "add", "update", "remove", "set_text"],
};
// Those with events of Marasi's to listen to.
const LISTENING = ["documents", "traffic"];

export const project = (link) =>
  Object.fromEntries(
    Object.entries(METHODS).map(([space, names]) => {
      const methods = Object.fromEntries(names.map((name) => [name, (...args) => link.request(`${space}.${name}`, ...args)]));
      if (LISTENING.includes(space)) methods.on = (event, callback) => link.listen(space, event, callback);
      return [space, Object.freeze(methods)];
    }),
  );

// The actions the project's running extensions offer, for the menus: a menu
// opens with what is here and reads nothing. Its value is
// [{ id, name, digest, actions: [{ id, label, on, route, confirm }] }], by
// name, without the extensions that offer none.
import { derived } from "svelte/store";

/** `manifests` is createExtensionManifests's. */
export const createExtensionActions = (manifests) =>
  derived(manifests, (running) => running.flatMap(({ manifest, ...extension }) => (manifest?.actions?.length ? [{ ...extension, actions: manifest.actions }] : [])));

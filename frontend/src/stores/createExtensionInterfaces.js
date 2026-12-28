// The interfaces of the project's running extensions, for the rail, the
// shortcuts and the pages. Its value is [{ id, name, packageId, digest,
// permissions, ui, styles, background, label, title, icon }], by the extension's
// name, without those this app can't open. Empty while interfaces are off.
import { derived } from "svelte/store";
import { openableInterface, plainName } from "../lib/extensions/interface/manifest.js";

/** `manifests` is createExtensionManifests's, and `allowed` a store of whether interfaces may run (interfacesAllowed). */
export const createExtensionInterfaces = (manifests, allowed) =>
  derived([manifests, allowed], ([running, mayRun]) =>
    (mayRun ? running : []).flatMap(({ id, name, digest, permissions, manifest }) => {
      const found = openableInterface(manifest);
      return found ? [{ id, digest, permissions, packageId: manifest.id, ...found, name: plainName(name) || manifest.id }] : [];
    }),
  );

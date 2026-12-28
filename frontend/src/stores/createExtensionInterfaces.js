// The interfaces of the project's running extensions, for the rail, the
// shortcuts and the pages. Its value is [{ id, name, packageId, digest,
// permissions, ui, styles, background, label, icon }], by the extension's name, without those
// this app can't open.
import { derived } from "svelte/store";
import { interfaceOf } from "../lib/extensions/interface/manifest.js";

/** `manifests` is createExtensionManifests's. */
export const createExtensionInterfaces = (manifests) =>
  derived(manifests, (running) =>
    running.flatMap(({ id, name, digest, permissions, manifest }) => {
      const { problem, ...found } = interfaceOf(manifest) ?? { problem: "none" };
      return problem ? [] : [{ id, name, digest, permissions, packageId: manifest.id, ...found }];
    }),
  );

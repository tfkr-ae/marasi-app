// Read-only metadata about the running rig and open project (`marasi.info`),
// pushed synchronously when the bridge starts (before `ready()` resolves) and
// refreshed if the rig's development mark or project name changes.
import { get } from "svelte/store";
import { projectName } from "../../../openProgress.js";

export function infoOf(mount) {
  const state = get(mount.app.extensions);
  const ext = mount.extension();
  const projectPath = state?.project?.path ?? "";
  return {
    rig_id: ext?.id ?? mount.id,
    package_id: ext?.packageId ?? "",
    rig_version: ext?.version ?? "",
    api_level: Number(mount.app.apiLevel?.() ?? 1),
    development: Boolean(ext?.development),
    project_name: projectPath ? projectName(projectPath) : "",
  };
}

export const info = {
  start(mount) {
    let last = "";
    const publish = () => {
      const next = infoOf(mount);
      const serialized = JSON.stringify(next);
      if (serialized === last) return;
      last = serialized;
      mount.push("info", "info", next);
    };
    publish();
    return mount.app.extensions.subscribe(() => {
      if (mount.extension()) publish();
    });
  },
};

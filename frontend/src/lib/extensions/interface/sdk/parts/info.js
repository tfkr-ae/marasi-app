// Read-only `marasi.info` metadata: populated from the document's initial
// payload (if provided) and updated synchronously before `ready()` resolves.

const EMPTY = {
  rig_id: "",
  package_id: "",
  rig_version: "",
  api_level: 1,
  development: false,
  project_name: "",
};

const normalized = (value) => ({
  rig_id: String(value?.rig_id ?? ""),
  package_id: String(value?.package_id ?? ""),
  rig_version: String(value?.rig_version ?? ""),
  api_level: Number(value?.api_level ?? 1),
  development: Boolean(value?.development),
  project_name: String(value?.project_name ?? ""),
});

export function info(link, _win, { info: given } = {}) {
  let current = given ? normalized(given) : { ...EMPTY };
  link.onPush("info", "info", (next) => {
    current = normalized(next);
  });
  return {
    info: {
      get rig_id() {
        return current.rig_id;
      },
      get package_id() {
        return current.package_id;
      },
      get rig_version() {
        return current.rig_version;
      },
      get api_level() {
        return current.api_level;
      },
      get development() {
        return current.development;
      },
      get project_name() {
        return current.project_name;
      },
    },
  };
}

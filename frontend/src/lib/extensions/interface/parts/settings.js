// The extension's settings, to read: only the researcher changes them.
import { SETTINGS_KIND } from "../../../../stores/extensionsApi.js";
import { string } from "../arguments.js";
import { refuse } from "../refusal.js";
import { send } from "../request.js";

export const settings = {
  operations: {
    "settings.get": {
      permission: null,
      async run(mount, key) {
        string(key, "key");
        const { settings } = await send(mount, "GET", `/rigs/${mount.id}`);
        if (!Object.hasOwn(settings ?? {}, key)) throw refuse("unknown_setting", `setting "${key}" is not declared in manifest.json`);
        return settings[key];
      },
    },
    "settings.get_all": {
      permission: null,
      async run(mount) {
        const { settings } = await send(mount, "GET", `/rigs/${mount.id}`);
        return { ...(settings ?? {}) };
      },
    },
  },
  sources: {
    settings: {
      permission: null,
      listen(mount, name, forward) {
        if (name !== "change") throw refuse("unknown_event", `settings has no event ${name}, only: change`);
        let active = true;
        let seq = 0;
        const refresh = () => {
          const mine = ++seq;
          send(mount, "GET", `/rigs/${mount.id}`)
            .then(({ settings }) => {
              if (active && mine === seq) forward({ ...(settings ?? {}) });
            })
            .catch(() => {});
        };
        const isOwnSettingsDoc = (event) =>
          event?.owner_type === "rig" && event?.owner_id === mount.id && event?.kind === SETTINGS_KIND;
        const stops = [
          mount.app.service.on("document.created", (event) => isOwnSettingsDoc(event) && refresh()),
          mount.app.service.on("document.updated", (event) => isOwnSettingsDoc(event) && refresh()),
          mount.app.service.on("document.deleted", (event) => isOwnSettingsDoc(event) && refresh()),
          mount.app.service.on("rig.library.settings.updated", (event) => {
            const pkg = mount.extension()?.packageId;
            if (pkg && event?.package_id === pkg) refresh();
          }),
        ];
        return () => {
          active = false;
          stops.forEach((stop) => stop());
        };
      },
    },
  },
};

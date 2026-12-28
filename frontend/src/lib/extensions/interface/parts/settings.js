// The extension's settings, to read: only the researcher changes them.
import { string } from "../arguments.js";
import { refuse } from "../refusal.js";
import { send } from "../request.js";

export const settings = {
  operations: {
    "settings.get": {
      permission: null,
      async run(mount, key) {
        string(key, "key");
        const { settings } = await send(mount, "GET", `/extensions/${mount.id}`);
        if (!Object.hasOwn(settings ?? {}, key)) throw refuse("unknown_setting", `setting "${key}" is not declared in manifest.json`);
        return settings[key];
      },
    },
  },
};

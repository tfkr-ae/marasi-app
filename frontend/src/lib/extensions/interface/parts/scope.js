// The project's scope, to read. Marasi's Lua API names the methods, arguments
// and results. Changing it isn't here: the control API can't store a rule as
// the extension's, which its own Extension route can.
import { string } from "../arguments.js";
import { send } from "../request.js";
import { toRule } from "../shapes.js";

const permission = "scope:read";
const read = (mount) => send(mount, "GET", "/scope");

export const scope = {
  operations: {
    "scope.rules": { permission, run: async (mount) => (await read(mount)).rules.map(toRule) },
    "scope.default_policy": { permission, run: async (mount) => (await read(mount)).default },
    "scope.enabled": { permission, run: async (mount) => (await read(mount)).enabled },
    // Lua gives two values, so this is an array of them.
    "scope.check": {
      permission,
      async run(mount, url) {
        const { in_scope, rule, scope_enabled } = await send(mount, "POST", "/scope/check", { body: { url: string(url, "url") } });
        // The route tells what the rules say, even while the switch is off
        // and everything is in scope.
        return scope_enabled ? [in_scope, rule?.id ?? null] : [true, null];
      },
    },
  },
};

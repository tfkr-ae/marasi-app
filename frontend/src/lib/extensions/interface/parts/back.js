// Mobile step-back (`marasi.ui.on_back`): when the interface is visible and
// has registered a back handler, Android Back asks the interface first and
// stays on the page if the handler returns true. A bounded timeout ensures a
// hung rig cannot trap Back.
import { boolean, integer } from "../arguments.js";
import { BACK_TIMEOUT_MS } from "../back.js";

const states = new WeakMap();
function stateOf(mount) {
  if (!states.has(mount)) states.set(mount, { hasHandler: false, nextId: 0, pending: null });
  return states.get(mount);
}

function finish(mount, id, handled) {
  const state = stateOf(mount);
  if (!state.pending || state.pending.id !== id) return;
  const { timer, leave } = state.pending;
  clearTimeout(timer);
  state.pending = null;
  if (!handled && mount.isShown() && mount.extension() !== null) leave();
}

function backListen(mount, active) {
  stateOf(mount).hasHandler = boolean(active, "active");
}

function backReply(mount, id, handled) {
  finish(mount, integer(id, "id"), boolean(handled, "handled"));
}

export const back = {
  operations: {
    "ui.back_listen": { permission: null, run: backListen },
    "ui.back_reply": { permission: null, run: backReply },
  },
  start(mount) {
    const state = stateOf(mount);
    const register = mount.app.back?.register;
    const unregister = register?.({
      isShown: () => mount.isShown() && mount.extension() !== null,
      hasHandler: () => state.hasHandler,
      ask(leave) {
        if (state.pending) return true;
        const id = ++state.nextId;
        const timer = setTimeout(() => finish(mount, id, false), BACK_TIMEOUT_MS);
        state.pending = { id, timer, leave };
        mount.push("back", "press", { id });
        return true;
      },
    });
    return () => {
      unregister?.();
      if (state.pending) {
        const { timer, leave } = state.pending;
        clearTimeout(timer);
        state.pending = null;
        if (mount.isShown()) leave();
      }
      state.hasHandler = false;
    };
  },
};

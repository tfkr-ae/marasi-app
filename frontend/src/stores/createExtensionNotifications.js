// What extensions tell the researcher with `marasi:emit("notify", …)`: a
// toast with the extension's name, and Show when it carries an `open`. It
// never goes anywhere by itself. The store's value is the set of extensions
// the project mutes, by installation id, each a Client setting of its own.
//
// An extension has at most one toast. A burst replaces it with the newest
// notification every NEXT_TOAST_MS, with how many it stands for besides.
import { get, writable } from "svelte/store";
import { shortName } from "../lib/extensions/extensionText.js";
import { toResult } from "../lib/extensions/openTarget.js";
import { isSuperseded } from "../lib/service/errors.js";
import { toastDone, toastJump } from "../lib/toasts.js";
import { APP_CLIENT, createClientSettings } from "./clientSettingsApi.js";
import { headersOf } from "./extensionsApi.js";
import { createEchoTracker } from "./ownWriteEcho.js";

const MUTED_PREFIX = "extension.muted.";
/** How long an extension's toast stays before a newer notification replaces it. */
export const NEXT_TOAST_MS = 1000;

/** `client` is the service client, and `call` the extensions store's, which carries the Project token. */
export function createExtensionNotifications(client, call, { canOpenInterface = () => true } = {}) {
  const muted = writable(new Set());
  // Bumped by clear: what was out for the last project changes nothing.
  let generation = 0;
  // Counts the mutes saved, so a read that crossed one starts over.
  let saved = 0;
  let loaded = false;
  let screen = null;
  const ownWrites = createEchoTracker();
  const keyReads = new Map();
  const nextKeyRead = (id) => {
    const seq = (keyReads.get(id) ?? 0) + 1;
    keyReads.set(id, seq);
    return seq;
  };
  // By extension: `toast` on screen, standing for `count` notifications;
  // `next`, the newest that waits, with `waiting` of them; and the timer.
  const lanes = new Map();

  const mute = (id, on) =>
    muted.update((ids) => {
      const next = new Set(ids);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  function show(lane) {
    const { id, name, message, open } = lane.next;
    const count = (lane.toast ? lane.count : 0) + lane.waiting;
    const replaced = lane.toast;
    Object.assign(lane, { toast: null, next: null, count, waiting: 0 });
    if (replaced) screen.toastStore.close(replaced);
    const text = `${shortName(name)}: ${message}${count > 1 ? ` (+${count - 1})` : ""}`;
    const callback = ({ id, status }) => {
      if (status === "closed" && lane.toast === id) lane.toast = null;
    };
    const { toastStore, follow } = screen;
    lane.toast = open
      ? toastJump(toastStore, text, "Show", () => follow(open, () => true, { rigId: id }), { callback })
      : toastDone(toastStore, text, { callback });
    lane.timer = setTimeout(() => {
      lane.timer = null;
      if (lane.next) show(lane);
    }, NEXT_TOAST_MS);
  }

  function drop(id) {
    const lane = lanes.get(id);
    if (!lane) return;
    lanes.delete(id);
    clearTimeout(lane.timer);
    if (lane.toast) screen?.toastStore.close(lane.toast);
  }

  // Shows what waited for the muted extensions to be read, or for a screen.
  function showWaiting() {
    if (!loaded || !screen) return;
    for (const [id, lane] of lanes) {
      if (get(muted).has(id)) drop(id);
      else if (lane.next && !lane.timer) show(lane);
    }
  }

  async function load() {
    const run = generation;
    try {
      let before;
      let items;
      do {
        before = saved;
        items = await createClientSettings(client).list(MUTED_PREFIX);
        if (run !== generation) return;
      } while (before !== saved);
      muted.set(new Set(items.filter((item) => item.value === true).map((item) => item.key.slice(MUTED_PREFIX.length))));
    } catch (err) {
      if (run !== generation || isSuperseded(err)) return;
      console.error("Reading the muted extensions failed:", err);
    }
    loaded = true;
    showWaiting();
  }

  return {
    subscribe: muted.subscribe,
    load,
    /** Forgets the project, with the toasts whose Show would go to it. */
    clear() {
      generation++;
      loaded = false;
      ownWrites.clear();
      keyReads.clear();
      for (const id of [...lanes.keys()]) drop(id);
      muted.set(new Set());
    },

    /** Mutes `id` in this project, or not. Rejects, taking it back, when it isn't saved. */
    async setMuted(id, on) {
      const run = generation;
      const key = MUTED_PREFIX + id;
      nextKeyRead(id);
      const echo = ownWrites.begin(key);
      mute(id, on);
      if (on) drop(id);
      try {
        await call(null, "muting an extension", (link, tokens) => {
          const settings = createClientSettings(link);
          const options = { headers: headersOf(tokens) };
          return on ? settings.set(key, true, options) : settings.delete(key, options);
        });
        echo.done();
        saved++;
        // A read may have landed while it was being saved.
        if (run === generation) mute(id, on);
      } catch (err) {
        echo.cancel();
        if (run === generation) mute(id, !on);
        throw err;
      }
    },

    /** client_setting.updated: rereads only the named mute key when another client changed it. */
    async onSettingUpdated({ client: name, key } = {}) {
      if (name !== APP_CLIENT || !key?.startsWith(MUTED_PREFIX)) return;
      if (ownWrites.take(key)) return;
      const id = key.slice(MUTED_PREFIX.length);
      if (!id) return;
      const run = generation;
      const seq = nextKeyRead(id);
      const before = saved;
      try {
        const setting = await createClientSettings(client).get(key);
        if (run !== generation || keyReads.get(id) !== seq || before !== saved) return;
        const isMuted = setting?.value === true;
        mute(id, isMuted);
        if (isMuted) drop(id);
      } catch (err) {
        if (run !== generation || isSuperseded(err)) return;
        console.error("Reading a muted extension setting failed:", err);
      }
    },

    /** client_setting.deleted: unmutes the named rig when another client removed its mute. */
    onSettingDeleted({ client: name, key } = {}) {
      if (name !== APP_CLIENT || !key?.startsWith(MUTED_PREFIX)) return;
      if (ownWrites.take(key)) return;
      const id = key.slice(MUTED_PREFIX.length);
      if (!id) return;
      nextKeyRead(id);
      mute(id, false);
    },

    /** extension.event: only `notify` is for the researcher. */
    onEvent({ id, name, event, payload }) {
      if (event !== "notify" || get(muted).has(id)) return;
      const { message, open: parsedOpen } = toResult(payload);
      if (!message) return;
      const open = parsedOpen?.type === "interface" && !canOpenInterface(id) ? null : parsedOpen;
      if (!lanes.has(id)) lanes.set(id, { toast: null, count: 0, next: null, waiting: 0, timer: null });
      const lane = lanes.get(id);
      lane.next = { id, name, message, open };
      lane.waiting++;
      showWaiting();
    },

    /**
     * Shows the notifications in `toastStore` until the returned function is
     * called. `follow(open)` goes to one's result (followerFor).
     */
    showOn(toastStore, follow) {
      screen = { toastStore, follow };
      showWaiting();
      return () => (screen = null);
    },
  };
}

// What the approval prompt (ApprovalModal.svelte) shows and does: which copy
// is restored, the settings and API keys typed, and the order in which they
// are saved. `app` and `meta` are approval.js's. The store's value is
//
// - `ext`, the extension or package under review, `values` its settings as
//   typed and `keys` the API keys typed, by key;
// - `copies`, the removed copies to choose from, and `restore`, the chosen
//   one's id or null to start fresh. While there are any, nothing is
//   installed yet: approving or putting off installs it first, held for
//   approval, so nothing starts before it was reviewed;
// - `notice`, why it asks again; `busy`; and `done`, once it is to close.
//
// A reconnect to the same project keeps it all. What the lost connection cut
// off may have reached Marasi or not, so the prompt says so, waits for the
// extensions as they are then, and goes on from there.
import { get, writable } from "svelte/store";
import { toastOutcome } from "./approval.js";
import { isSuperseded } from "../service/errors.js";
import { toastRefusal } from "./extensionText.js";
import { declaredSettings, missingKeys, reviewedSettings } from "./settings.js";

export function createApprovalPrompt({ store, toastStore, interfaces }, { ext, copies = [], from, place = store.place() }) {
  const state = writable({ ext, copies, restore: null, values: { ...ext.settings }, keys: {}, notice: "", busy: false, done: false });
  const now = () => get(state);
  const set = (fields) => state.update((s) => ({ ...s, ...fields }));
  // Whether the prompt was taken away, and whether Not now was tried: if the prompt is still there, it failed.
  let left = false;
  let triedNotNow = false;
  // Whether an install was sent, and the version an approval was sent for: either may have gone through unseen.
  let installSent = false;
  let approvalSent = null;

  // Another version, or another copy's settings: the form starts again.
  const show = (shown, fields) => set({ ext: shown, values: { ...shown.settings }, ...fields });

  /** Restores the copy `id`, or starts fresh with null. The API keys typed are for every copy. */
  function choose(id) {
    const settings = copies.find((copy) => copy.id === id)?.settings ?? ext.settings;
    show({ ...now().ext, settings }, { restore: id });
  }
  if (copies.length) choose(copies[0].id);

  // Another client can approve or remove what is shown, or install it first.
  function stillWaits({ installed, waiting }) {
    const { ext: shown, copies: choice } = now();
    return choice.length ? !installed.some((e) => e.packageId === shown.packageId) : waiting.some((e) => e.id === shown.id);
  }
  // An install that was cut off went through: the prompt is now over that copy.
  function adopt({ waiting }) {
    const { ext: shown, copies: choice } = now();
    const made = installSent && choice.length && waiting.find((e) => e.packageId === shown.packageId);
    if (made) set({ ext: { ...shown, id: made.id }, copies: [] });
  }
  const sameKeys = (a, b) => a === b || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((k, i) => k === b[i]));
  // Never closes it while busy: run checks again once that has ended.
  function check() {
    if (now().busy || now().done) return;
    if (place.left()) return set({ done: true });
    const state = get(store);
    // The project is being read again.
    if (!state.loaded) return;
    adopt(state);
    const { ext: shown } = now();
    if (state.selected?.packageId === shown.packageId && Array.isArray(state.selected.savedKeys) && !sameKeys(state.selected.savedKeys, shown.savedKeys)) {
      set({ ext: { ...shown, savedKeys: state.selected.savedKeys } });
    }
    if (stillWaits(state)) return;
    const approved = approvalSent && state.installed.find((e) => e.id === now().ext.id);
    if (approved) finish(approved);
    else set({ done: true });
  }
  const unfollow = store.subscribe(check);

  // Each step goes to the prompt's project. A restarted service has other
  // tokens for it, which the refusal read.
  async function here(step) {
    const at = place.bind();
    try {
      return await step(at);
    } catch (err) {
      if (err?.code !== "project_changed") throw err;
      return step(place.bind());
    }
  }

  // Installs what was picked. It is then like any other that waits.
  async function install() {
    const installed = await here((at) => {
      installSent = true;
      return store.install(from, { reattachFrom: now().restore, awaitApproval: true, at });
    });
    store.select(installed.id);
    set({ ext: { ...now().ext, id: installed.id }, copies: [] });
  }

  // Whether `fresh` is what the prompt shows. If not, it shows it.
  function asShown(fresh) {
    const { ext: shown, values } = now();
    if (fresh.digest !== shown.digest) {
      show(fresh, { keys: {}, notice: "Rig changed" });
      return false;
    }
    const moved = declaredSettings(shown).filter(({ key }) => fresh.settings[key] !== shown.settings[key]);
    if (!moved.length) return true;
    const theirs = Object.fromEntries(moved.map(({ key }) => [key, fresh.settings[key]]));
    set({ ext: fresh, values: { ...values, ...theirs }, notice: "Settings changed" });
    return false;
  }

  // Its interface is approved with it, when it is the version approved here.
  function finish(extension) {
    if (approvalSent?.digest === extension.digest) interfaces.cover(approvalSent);
    set({ done: true });
    toastOutcome(toastStore, extension, "approved");
  }

  async function run(what, steps) {
    if (now().busy || now().done) return;
    set({ busy: true, notice: "" });
    try {
      place.bind();
      await steps();
    } catch (err) {
      const code = place.left();
      if (code) toastRefusal(toastStore, what, { code });
      else if (isSuperseded(err)) set({ notice: "Connection lost" });
      else toastRefusal(toastStore, what, err);
    } finally {
      set({ busy: false });
      check();
    }
  }

  // The keys are saved before the approval, so that it starts with them, and
  // the settings with it. Marasi merges those over what is saved, so what is
  // saved is read again just before and checked with its settingsToken.
  const approve = () =>
    run("Not approved", async () => {
      if (now().copies.length) await install();
      const { id } = now().ext;
      for (const { key } of missingKeys(now().ext)) {
        const value = now().keys[key];
        if (value) await here(() => store.saveKey(id, key, value));
      }
      const fresh = await here(() => store.details(id));
      if (left) return;
      if (fresh.status !== "untrusted") return finish(fresh);
      if (!asShown(fresh)) return;
      const { ext: shown, values } = now();
      approvalSent = shown;
      const { approved, extension } = await here(() =>
        store.approve(id, shown.digest, {
          settings: reviewedSettings(declaredSettings(shown), shown.settings, values),
          settingsToken: fresh.settingsToken,
        }),
      );
      if (approved || extension.status !== "untrusted") finish(extension);
      else if (asShown(extension)) set({ ext: extension, notice: "Settings changed" });
    });

  /** Leaves it waiting in the list. If that fails, the prompt stays with its choice. */
  const notNow = () =>
    run("Not added", async () => {
      triedNotNow = true;
      if (now().copies.length) await install();
      set({ done: true });
    });

  return {
    subscribe: state.subscribe,
    choose,
    setValue: (key, value) => set({ values: { ...now().values, [key]: value } }),
    setKey: (key, value) => set({ keys: { ...now().keys, [key]: value } }),
    approve,
    notNow,
    /** The X and Escape: Not now, or away for good once that has failed. Nothing while busy. */
    close: async () => (triedNotNow && !now().busy ? set({ done: true }) : notNow()),
    /** The prompt is gone. Taken away before it was done, it approves nothing, and what was picked waits. */
    leave() {
      left = true;
      unfollow();
      const { busy, done, copies: choice } = now();
      if (busy || done || !choice.length) return;
      install().catch((err) => {
        const code = place.left();
        toastRefusal(toastStore, "Not added", code ? { code } : err);
      });
    },
  };
}

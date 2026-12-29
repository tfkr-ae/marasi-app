// Which interfaces start with the project on this device, and the guard that
// keeps one that hangs from freezing the app at every launch
// (interface_start.go). An interface may share the page's thread, so the
// device hears of it before it starts, until the page has answered for a
// while beside it, and then regularly that the page still does.
//
// Its value is `{known, on, off, held}`: package IDs of those the researcher
// turned on and off, and of those held because the app stopped while they ran.
// For any other its approval says (createInterfaceApprovals.js). Until it is
// `known`, nothing starts by itself.
import { writable } from "svelte/store";

/** How long the page answers beside a started interface before that one is proven. */
export const PROVEN_MS = 3000;
/** How often the page says that it answers. Go waits three times as long. */
export const REPORT_MS = 2000;

/** Whether `packageId` starts with the project, by the store's value. `agreed` is whether its approval said so. */
export const startsWithProject = ({ known, on, off, held }, packageId, agreed) => known && !off.includes(packageId) && !held.includes(packageId) && (agreed || on.includes(packageId));

/**
 * `device` is the Go app: `read()` and `turn(packageId, on)` and
 * `release(packageId)` resolve to `{on, off, held}`, and `report(starting, running)` saves what runs. `visible` is
 * a store of whether the page is on screen: a hidden page's timers may sleep,
 * so it says that it runs none.
 */
export function createInterfaceStarts(device, visible) {
  const store = writable({ known: false, on: [], off: [], held: [] });
  const running = new Set();
  let shown = true;
  let timer = null;
  // One call at a time: two under way could arrive in the other order.
  let last = Promise.resolve();
  const inTurn = (call) => (last = last.catch(() => {}).then(call));

  const ids = (entries) => [...new Set(entries.map((e) => e.packageId))];
  function report() {
    clearTimeout(timer);
    return inTurn(async () => {
      const now = [...running];
      try {
        await device.report(ids(now.filter((e) => e.starting && !e.answered)), shown ? ids(now) : []);
      } finally {
        clearTimeout(timer);
        if (shown && running.size) timer = setTimeout(quietly, REPORT_MS);
      }
    });
  }
  const quietly = () => report().catch((err) => console.error("Reporting the running interfaces failed:", err));
  visible.subscribe((now) => {
    if (now === shown) return;
    shown = now;
    // Hearing of it is an answer too, and a suspended app may never be back.
    for (const entry of running) entry.answered = !now;
    if (running.size) quietly();
  });
  const show = ({ on, off, held }) => store.set({ known: true, on, off, held });

  return {
    subscribe: store.subscribe,
    /**
     * Reads it, as a project opens and before any starts. The device holds
     * what this window hadn't proven, so those of the project before, which
     * are only now being closed, are called off first.
     */
    async read() {
      store.update((now) => ({ ...now, known: false }));
      try {
        if (running.size) {
          running.clear();
          await report();
        }
        show(await inTurn(() => device.read()));
      } catch (err) {
        console.error("Reading which interfaces start failed:", err);
      }
    },
    /**
     * Guards `packageId`'s interface, which may start once this resolves, to
     * what is called when it is gone. It must not start if this rejects.
     */
    async begin(packageId) {
      const entry = { packageId, starting: true, answered: false };
      running.add(entry);
      try {
        await report();
      } catch (err) {
        running.delete(entry);
        throw err;
      }
      const proven = setTimeout(() => {
        entry.starting = false;
        quietly();
      }, PROVEN_MS);
      return () => {
        clearTimeout(proven);
        if (running.delete(entry)) quietly();
      };
    },
    /** Turns it on or off for `packageId`. On, one that was held starts again. */
    turn: async (packageId, on) => show(await inTurn(() => device.turn(packageId, on))),
    /** Lets one that was held start again. */
    release: async (packageId) => show(await inTurn(() => device.release(packageId))),
  };
}

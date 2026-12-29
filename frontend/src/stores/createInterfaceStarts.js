// Which interfaces start with the project on this device (interface_start.go).
//
// Its value is `{known, on, off}`: package IDs of those the researcher turned
// on and off. For any other its approval says (createInterfaceApprovals.js).
// Until it is `known`, nothing starts by itself.
import { writable } from "svelte/store";

/** Whether `packageId` starts with the project, by the store's value. `agreed` is whether its approval said so. */
export const startsWithProject = ({ known, on, off }, packageId, agreed) => known && !off.includes(packageId) && (agreed || on.includes(packageId));

/** `device` is the Go app: `read()` and `turn(packageId, on)` resolve to `{on, off}`. */
export function createInterfaceStarts(device) {
  const store = writable({ known: false, on: [], off: [] });
  const show = ({ on, off }) => store.set({ known: true, on, off });
  return {
    subscribe: store.subscribe,
    /** Reads it, as a project opens. */
    read: () => device.read().then(show, (err) => console.error("Reading which interfaces start failed:", err)),
    /** Turns it on or off for `packageId`. */
    turn: async (packageId, on) => show(await device.turn(packageId, on)),
  };
}

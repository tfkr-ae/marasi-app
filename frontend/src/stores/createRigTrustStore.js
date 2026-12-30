// This machine's approved rig packages and Checkpoint scripts, as Settings →
// Rigging shows them (and as a rig's Permissions section revokes them).
// Approvals belong to the connected Marasi instance machine and apply to every
// project opened on it. Backend calls go through the injected `api`
// (createRigTrustApi's shape), so tests run against a fake service client.
import { derived, writable } from "svelte/store";
import { latestRequest } from "../lib/latestRequest.js";

const byApprovedDesc = (a, b) =>
  (b.approvedAt ?? "").localeCompare(a.approvedAt ?? "") ||
  (a.packageId ?? "").localeCompare(b.packageId ?? "") ||
  (a.digest ?? "").localeCompare(b.digest ?? "");

export function createRigTrustStore(api) {
  const initial = () => ({
    loaded: false,
    failed: false,
    revoking: {},
    packages: [],
    checkpointScripts: [],
  });
  const store = writable(initial());

  // Bumped by clear, so an answer from the last service is dropped.
  let generation = 0;
  // How many Settings → Rigging sections are open, which a switch reads for.
  let open = 0;
  const reads = latestRequest();

  const view = derived(store, (state) => ({
    loaded: state.loaded,
    failed: state.failed,
    revoking: state.revoking,
    packages: [...state.packages].sort(byApprovedDesc),
    checkpointScripts: [...state.checkpointScripts].sort(byApprovedDesc),
  }));

  function setRevoking(digest, active, thisRun) {
    if (thisRun !== generation) return;
    store.update((state) => {
      const next = { ...state.revoking };
      if (active) next[digest] = true;
      else delete next[digest];
      return { ...state, revoking: next };
    });
  }

  async function load() {
    const thisRun = generation;
    const latest = reads.start();
    try {
      const { packages, checkpointScripts } = await api.list();
      if (thisRun === generation && latest()) {
        store.update((state) => ({
          ...state,
          loaded: true,
          failed: false,
          packages,
          checkpointScripts,
        }));
      }
    } catch (err) {
      if (thisRun === generation && latest()) {
        store.update((state) => ({ ...state, failed: true }));
      }
      throw err;
    }
  }

  return {
    subscribe: view.subscribe,

    /** Reads this machine's approvals afresh. */
    load,

    /** Settings → Rigging opened: reads approvals, and again after a switch until close. */
    open() {
      open++;
      return load();
    },

    /** Settings → Rigging closed. */
    close() {
      open = Math.max(0, open - 1);
    },

    /** Reads again only while Settings → Rigging is open. */
    reload: () => (open ? load() : Promise.resolve()),

    /** Forgets the last service's approvals and drops reads under way. */
    clear() {
      generation++;
      reads.start();
      store.set(initial());
    },

    /**
     * Revokes the approval for `digest` (either a rig package version or a
     * Checkpoint script). Stops what it allowed in the open project on Marasi
     * and drops it from the list at once.
     */
    async revoke(digest) {
      const thisRun = generation;
      setRevoking(digest, true, thisRun);
      try {
        await api.revoke(digest);
        if (thisRun === generation) {
          store.update((state) => {
            const revoking = { ...state.revoking };
            delete revoking[digest];
            return {
              ...state,
              revoking,
              packages: state.packages.filter((p) => p.digest !== digest),
              checkpointScripts: state.checkpointScripts.filter((s) => s.digest !== digest),
            };
          });
        }
      } catch (err) {
        setRevoking(digest, false, thisRun);
        if (err?.code === "not_found" && thisRun === generation && open > 0) {
          await load().catch(() => {});
        }
        throw err;
      }
    },
  };
}

/**
 * Keeps `trustStore` on the connected service: a new session or connection
 * clears it, and each time a session enters connected the store reads again
 * if Settings → Rigging is open.
 */
export function followConnection(connectionStore, trustStore) {
  let prevId = null;
  let prevSession = null;
  let prevPhase = null;
  return connectionStore.subscribe((state) => {
    const id = state.connection?.id ?? null;
    const session = state.session ?? 0;
    const first = prevSession === null;
    const switched = !first && (id !== prevId || session !== prevSession);
    if (switched) trustStore.clear();
    const entered = state.phase === "connected" && (prevPhase !== "connected" || switched);
    prevId = id;
    prevSession = session;
    prevPhase = state.phase;
    if (entered && !first) trustStore.reload().catch(() => {});
  });
}

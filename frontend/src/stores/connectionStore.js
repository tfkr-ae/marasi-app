// The connection store bound to the app: the saved connections and their
// passwords through Go (connections.go, keychain.go), a local connection's
// instance through Go's ConnectLocal (Start and Stop through
// StartLocalInstance and StopLocalInstance), and the service through the app's service
// client. The lifecycle is in createConnectionStore.js.
import {
  AddRecentProject,
  BuiltWithMarasi,
  CarriedCLI,
  ClaimOwnedRun,
  ConfirmConnectionSwitch,
  ConfirmFollowProject,
  ConfirmProjectSwitch,
  ConfirmServiceRestart,
  ConnectLocal,
  ConnectionPassword,
  ListConnections,
  LocateCLI,
  SetActiveConnection,
  SetConnectionNoPassword,
  SetConnectionPassword,
  StartLocalInstance,
  StopLocalInstance,
} from "../lib/bindings/github.com/tfkr-ae/marasi-app/app.js";
import { service } from "../lib/service/index.js";
import { get } from "svelte/store";
import { createConnectionStore } from "./createConnectionStore.js";
import { connectionServiceApi } from "./connectionServiceApi.js";
import { interfaceStores } from "./interfaceStoresStore.js";
import { toolDocuments } from "../lib/tools/documents.js";
import { loadedProject, projectStore, resyncProject } from "./projectStore.js";
import { activeConnectionId, activeInstance, instanceOf } from "./activeConnection.js";
import { trackRecents } from "./recentProjects.js";
import { projectData } from "./projectData.js";
import { homeStore } from "./homeStore.js";
import { projectName } from "../lib/openProgress.js";
import { serviceCLIMismatch } from "../lib/connection/carried.js";
import { globalScopeStore } from "./scopeStore.js";
import { followConnection as followGlobalScope } from "./createGlobalScopeStore.js";
import { rigTrustStore } from "./rigTrustStore.js";
import { followConnection as followRigTrust } from "./createRigTrustStore.js";
import { machineSettingsStore } from "./machineSettingsStore.js";

export const connectionStore = createConnectionStore({
  ...connectionServiceApi(service, projectStore),
  listConnections: () => ListConnections(),
  connectLocal: (id) => ConnectLocal(id),
  claimOwnedRun: (id, runId) => ClaimOwnedRun(id, runId),
  startLocal: (id, project) => StartLocalInstance(id, project),
  stopLocal: (id) => StopLocalInstance(id),
  connectionPassword: (id) => ConnectionPassword(id),
  savePassword: (id, password) => SetConnectionPassword(id, password),
  forgetPassword: (id, origins) => SetConnectionNoPassword(id, origins),
  // What the service sees as this app's Origin when the password is off.
  appOrigin: () => globalThis.location?.origin ?? null,
  setActive: (id) => SetActiveConnection(id),
  // Leaving a connection: the last service's data goes before the next loads.
  clearStores: () => projectData.clear(),
  // A stop takes the proxy listener with it; Home shows it off, as a
  // listener.stopped event would, until Start loads the project again.
  serviceStopped: () => homeStore.onListener({ status: "stopped" }),
  // After a stream reset (expired or invalid) or a service without a run ID.
  resync: () => resyncProject(),
  // After a reconnect that found another project or a restarted service:
  // flush pending tool-document saves first, then ask Go if unsaved work remains.
  // The service already switched or restarted, so no WebSockets are closed here.
  confirmSwitch: async () => {
    await toolDocuments.saveBeforeLeaving();
    return ConfirmProjectSwitch(0);
  },
  // Before restarting the connected service: flush pending tool-document saves,
  // then ask Go about unsaved work, Armory runs, and open recorded WebSockets.
  confirmRestart: async (openWebSockets = 0) => {
    await toolDocuments.saveBeforeLeaving();
    return ConfirmServiceRestart(openWebSockets);
  },
  // Leaving the current connection for another: flush pending tool-document
  // saves first, then ask Go about unsaved work and Armory runs.
  confirmLeave: async () => {
    await toolDocuments.saveBeforeLeaving();
    return ConfirmConnectionSwitch();
  },
  // The interfaces' persisted stores and any pending tool-document saves.
  saveStores: async () => {
    await Promise.all([toolDocuments.saveBeforeLeaving(), interfaceStores.saveBeforeLeaving()]);
  },
  // Another client opened `project`: flush pending tool-document saves, then ask Go.
  confirmFollow: async (project) => {
    await toolDocuments.saveBeforeLeaving();
    return ConfirmFollowProject(projectName(project));
  },
  // Before the first load: a service other than the Marasi release this
  // build was made with waits on the start screen for Install (a local one,
  // where this platform carries the CLI) or Update (a remote), or Continue.
  // iOS and Android carry no CLI, only its version (BuiltWithMarasi).
  cliMismatch: async (connection, status) => {
    const [built, carried] = await Promise.all([BuiltWithMarasi(), CarriedCLI()]);
    const compare = (running) =>
      serviceCLIMismatch({ connection, status: running, carried: built, installable: carried?.available });
    const mismatch = compare(status);
    if (!mismatch || mismatch.remote) return mismatch;
    // The installed CLI's commit time orders two nightlies of one day.
    const cli = await LocateCLI();
    return cli?.version === status.version ? compare({ ...status, committed: cli.committed }) : mismatch;
  },
});

// Reconnects compare the service's project with the one loaded last, which
// a switch changes. Each project loaded joins the connection's recents.
loadedProject.subscribe(
  trackRecents({
    connectionId: () => get(connectionStore).connection.id,
    addRecent: (id, name, path) =>
      AddRecentProject(id, name, path).catch((err) => console.error("Saving the recent project failed:", err)),
    onLoaded: (path) => connectionStore.dispatch({ type: "PROJECT_LOADED", path }),
  }),
);
// The project store reads the active connection's recents.
connectionStore.subscribe((state) => activeConnectionId.set(state.connection.id));
// Work in a project carries on after a reconnect to it (createExtensionsStore's place).
connectionStore.subscribe((state) => activeInstance.set(instanceOf(state)));
// This machine's globals are the connected service's: a switch clears them,
// and an open Settings › Scope reads the new service's.
followGlobalScope(connectionStore, globalScopeStore);
// This machine's rig and Checkpoint script approvals belong to the connected
// service: a switch clears them, and an open Settings › Rigging reads anew.
followRigTrust(connectionStore, rigTrustStore);
// So do its machine settings, which an open Settings › Limits reads anew.
followRigTrust(connectionStore, machineSettingsStore);
// A change made elsewhere (the CLI, another client) keeps the details current.
for (const name of ["control_listener.updated", "control_listener.stopped", "control_listener.started"]) {
  service.on(name, (control) => connectionStore.dispatch({ type: "CONTROL_LOADED", control }));
}
// A restart another client (or `marasi service restart`) asks for shows in
// the banner until the new run answers; a failed one says why.
service.on("service.restarting", (restart) => connectionStore.dispatch({ type: "SERVICE_RESTARTING", restart }));
service.on("service.restart_failed", (failure) => connectionStore.dispatch({ type: "SERVICE_RESTART_FAILED", failure }));

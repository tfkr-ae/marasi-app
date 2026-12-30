// App-wide and per-project hidden headers store over Go bindings and the
// Marasi service client. Registers with projectData so project switches and
// stream resets load, clear, and resync the project override automatically.
import {
  GetHiddenHeadersConfig,
  ResetDefaultHiddenHeaders,
  SetDefaultHiddenHeaders,
  SetHiddenHeadersEnabled,
} from "../lib/bindings/github.com/tfkr-ae/marasi-app/app.js";
import { service } from "../lib/service/index.js";
import { createHiddenHeadersApi } from "./hiddenHeadersApi.js";
import { createHiddenHeadersStore } from "./createHiddenHeadersStore.js";
import { projectData } from "./projectData.js";

export const hiddenHeadersStore = createHiddenHeadersStore(
  createHiddenHeadersApi(service, {
    getAppConfig: () => GetHiddenHeadersConfig(),
    setEnabled: (on) => SetHiddenHeadersEnabled(on),
    saveDefaultHeaders: (headers) => SetDefaultHiddenHeaders(headers),
    resetDefaultHeaders: () => ResetDefaultHiddenHeaders(),
  }),
);

projectData.register("hiddenHeaders", {
  clear: hiddenHeadersStore.clear,
  load: hiddenHeadersStore.loadProject,
  resync: hiddenHeadersStore.resync,
});

service.on("client_setting.updated", hiddenHeadersStore.onSettingUpdated);
service.on("client_setting.deleted", hiddenHeadersStore.onSettingDeleted);

export const hiddenHeadersEnabled = hiddenHeadersStore.enabled;
export const defaultHiddenHeaders = hiddenHeadersStore.appHeaders;
export const hasProjectHiddenHeaders = hiddenHeadersStore.hasProjectOverride;
export const effectiveHiddenHeaders = hiddenHeadersStore.effectiveHeaders;
export const hiddenHeadersState = hiddenHeadersStore.editorState;

export const readHiddenHeaders = hiddenHeadersStore.readApp;
export const setHiddenHeadersEnabled = hiddenHeadersStore.setEnabled;
export const toggleHiddenHeaders = hiddenHeadersStore.toggleEnabled;

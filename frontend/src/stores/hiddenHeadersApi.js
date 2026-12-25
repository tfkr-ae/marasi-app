// The hidden headers' api: the app-wide toggle and default header list live
// in the app config (Go bindings, passed in as `appConfig`); an optional
// per-project override lives in the service's client-settings store under
// `editor.hidden_headers`.
import { createClientSettings } from "./clientSettingsApi.js";

export function createHiddenHeadersApi(client, appConfig) {
  const settings = createClientSettings(client);
  return {
    bind: () => client.bind?.(),
    getAppConfig: () => appConfig.getAppConfig(),
    setEnabled: (enabled) => appConfig.setEnabled(enabled),
    saveDefaultHeaders: (headers) => appConfig.saveDefaultHeaders(headers),
    resetDefaultHeaders: () => appConfig.resetDefaultHeaders(),
    getClientSetting: (key) => settings.get(key),
    setClientSetting: (key, value) => settings.set(key, value),
    deleteClientSetting: (key) => settings.delete(key),
  };
}

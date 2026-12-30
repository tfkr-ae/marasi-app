// The saved queries' api: app-wide queries and hidden built-ins stay in the
// app config (Go bindings, passed in as `appConfig`); the project's own are
// client settings on the service. Match counts leave out what the
// Ledger hides (`exclusion`, createLedgerExclusion), as its own do.
import { createClientSettings } from "./clientSettingsApi.js";
import { countTraffic } from "./trafficApi.js";

export function createSavedQueriesApi(client, { appConfig, exclusion }) {
  const settings = createClientSettings(client);
  return {
    /** The client bound to its connection now, for a multi-step action (boundAction.js). */
    bind: () => client.bind?.(),
    getAppSavedQueries: () => appConfig.getAppSavedQueries(),
    saveAppSavedQueries: (list) => appConfig.saveAppSavedQueries(list),
    setHiddenBuiltins: (ids) => appConfig.setHiddenBuiltins(ids),
    countMatches: async (query, options) => countTraffic(client, { query }, await exclusion.effective(), options),
    listClientSettings: (prefix) => settings.list(prefix),
    getClientSetting: (key) => settings.get(key),
    setClientSetting: (key, value) => settings.set(key, value),
    deleteClientSetting: (key) => settings.delete(key),
  };
}

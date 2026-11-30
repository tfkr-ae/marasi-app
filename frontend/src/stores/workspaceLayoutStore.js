// The app's workspace layout over the Go app config bindings
// (marasi_appconfig.yaml `workspace_layout`). The logic is in
// createWorkspaceLayout.js and lib/workspaceLayout.js, so tests load
// without bindings.
import {
  GetWorkspaceLayout,
  ResetWorkspaceLayout,
  SaveWorkspaceArea,
} from "../lib/bindings/github.com/tfkr-ae/marasi-app/app.js";
import { createWorkspaceLayout } from "./createWorkspaceLayout.js";

export const workspaceLayout = createWorkspaceLayout({
  get: () => GetWorkspaceLayout(),
  save: (area, fields) => SaveWorkspaceArea(area, fields),
  reset: () => ResetWorkspaceLayout(),
});

// A change made just before the window closes is saved instead of waiting.
globalThis.addEventListener?.("pagehide", () => workspaceLayout.flush());

export const layoutAreas = workspaceLayout.areas;
export const workspaceLayoutIsDefault = workspaceLayout.isDefault;
export const readWorkspaceLayout = workspaceLayout.read;
export const resetWorkspaceLayout = workspaceLayout.reset;

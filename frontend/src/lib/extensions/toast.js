// The toast an extension renders at the "toast" target
// (marasi.gui:render("toast", {message, variant})), as Skeleton toast
// settings. The variants "success", "warning" and "error" keep their kind
// (lib/toasts.js); any other variant ("primary", "surface", none) is neutral.
import { toastSettings } from "../toasts.js";

const kinds = { success: "success", warning: "warning", error: "error" };

export function extensionToast(schema = {}) {
  return toastSettings(kinds[schema.variant] ?? "neutral", schema.message);
}

// Streaming export of the open project via Marasi's GET /project/export and
// Go's domain-blind DownloadFileAs / CancelDownload bindings. Pure module so
// node --test covers it without Svelte or Wails (projectExport.test.js).
import { codeCause, codeIDs } from "./errorCodes.js";
import { formatBytes } from "./home/overview.js";
import { isSuperseded, ServiceError } from "./service/errors.js";

/** Go event name carrying DownloadProgress payloads while DownloadFileAs runs. */
export const FILE_DOWNLOAD_PROGRESS_EVENT = "file-download-progress";

/** Default filename for an exported `.marasi` project snapshot. */
export function exportFilename(name) {
  const clean = String(name ?? "")
    .trim()
    .replace(/[\\/]+/g, "-")
    .replace(/\.marasi$/i, "")
    .trim();
  return `${clean || "project"}.marasi`;
}

/** Concise status line for a DownloadProgress payload. */
export function exportProgressText(progress) {
  if (!progress || progress.phase === "connecting") return "Preparing snapshot…";
  if (progress.phase === "sharing") return "Opening share sheet…";
  const received = Number(progress.received ?? 0);
  const total = Number(progress.total ?? -1);
  if (total > 0) return `Exporting… ${formatBytes(received)} / ${formatBytes(total)}`;
  if (received > 0) return `Exporting… ${formatBytes(received)}`;
  return "Exporting…";
}

/**
 * Percentage (0–100) for Skeleton's ProgressBar, or undefined when
 * indeterminate (preparing snapshot, unknown Content-Length, or sharing).
 */
export function exportProgressPercent(progress) {
  if (!progress || progress.phase !== "downloading") return undefined;
  const received = Number(progress.received ?? 0);
  const total = Number(progress.total ?? -1);
  if (!(total > 0)) return undefined;
  return Math.max(0, Math.min(100, Math.round((received / total) * 100)));
}

/** Whether `err` indicates the researcher cancelled the download. */
export function isExportCancelled(err) {
  return codeIDs(err, "download_cancelled") !== null;
}

/**
 * User-facing error message for a failed project export, without raw routes,
 * error codes, or credentials.
 */
export function exportErrorText(err) {
  if (codeIDs(err, "project_changed") !== null || err?.code === "project_changed") {
    return "Another project is now open on the service. Reopen Export to export it.";
  }
  if (codeIDs(err, "save_dialog_unavailable") !== null) {
    return "File dialogs aren't available in server mode. Run marasi project export from a terminal instead.";
  }
  if (codeIDs(err, "download_not_found") !== null) {
    return "This Marasi service doesn't support project export.";
  }
  if (codeIDs(err, "download_unauthorized") !== null) {
    return "Authentication failed. Reconnect and try again.";
  }
  if (codeIDs(err, "download_interrupted") !== null) {
    return "Connection lost while exporting. No partial file was saved.";
  }
  if (codeIDs(err, "download_unreachable") !== null || err?.code === "unreachable" || err?.code === "timeout") {
    return "Couldn't reach the Marasi service.";
  }
  if (codeIDs(err, "download_write_failed") !== null) {
    const cause = codeCause(err, "download_write_failed")?.trim();
    return cause ? `Couldn't save the file: ${cause}` : "Couldn't save the file.";
  }
  return "Couldn't export the project.";
}

let nextTransferSeq = 0;
function defaultTransferId() {
  return `export-${Date.now().toString(36)}-${++nextTransferSeq}`;
}

/**
 * Creates a cancellable project exporter over the service client and Go's
 * DownloadFileAs / CancelDownload bindings.
 *
 * Each `start({ name, path, onProgress })` returns `{ promise, cancel }`:
 * - `promise` resolves to `{ status: "exported", path, filename }`,
 *   `{ status: "cancelled" }`, or `{ status: "superseded" }`, and rejects on
 *   failure (pass to `exportErrorText`).
 * - `cancel()` aborts the active transfer in Go so its temp file is removed.
 */
export function createProjectExporter({
  client,
  downloadFileAs,
  cancelDownload,
  subscribeProgress,
  makeId = defaultTransferId,
}) {
  return {
    start({ name, path = null, onProgress = () => {} } = {}) {
      const transferId = makeId();
      const filename = exportFilename(name);
      let cancelledByUser = false;
      let started = false;
      let finished = false;
      let stopListening = null;
      let stopAbort = null;

      const cancel = () => {
        if (finished) return;
        cancelledByUser = true;
        if (started) {
          Promise.resolve(cancelDownload(transferId)).catch(() => {});
        }
      };

      const cleanup = () => {
        finished = true;
        stopListening?.();
        stopListening = null;
        stopAbort?.();
        stopAbort = null;
      };

      const promise = (async () => {
        const link = client.bind();
        if (link.signal) {
          const onConnAbort = () => {
            if (!finished && started) {
              Promise.resolve(cancelDownload(transferId)).catch(() => {});
            }
          };
          link.signal.addEventListener("abort", onConnAbort, { once: true });
          stopAbort = () => link.signal.removeEventListener("abort", onConnAbort);
        }

        try {
          const status = await link.get("/service/status", undefined, { cache: "no-store" });
          if (cancelledByUser) return { status: "cancelled" };
          if (!link.live()) return { status: "superseded" };
          if (path && status?.project && status.project !== path) {
            throw new ServiceError("GET /project/export: project_changed: another project is open", {
              code: "project_changed",
              status: 409,
              ids: [],
            });
          }

          const target = link.target("/project/export");
          if (!target) {
            throw new ServiceError("GET /project/export: unreachable: no active connection", {
              code: "unreachable",
              ids: [],
            });
          }
          const token = typeof status?.project_token === "string" ? status.project_token : "";

          stopListening = subscribeProgress(FILE_DOWNLOAD_PROGRESS_EVENT, (data) => {
            if (!data || data.transferId !== transferId) return;
            onProgress(data);
          });

          started = true;
          if (cancelledByUser) return { status: "cancelled" };

          const saved = await downloadFileAs({
            transferId,
            title: "Export Project",
            defaultName: filename,
            filterName: "Marasi Project (*.marasi)",
            filterPattern: "*.marasi",
            url: target.url,
            password: target.password,
            headers: token ? { "X-Marasi-Project-Token": token } : {},
          });

          if (!link.live()) return { status: "superseded" };
          if (cancelledByUser || !saved) return { status: "cancelled" };
          return { status: "exported", path: saved, filename };
        } catch (err) {
          if (isSuperseded(err) || !link.live()) return { status: "superseded" };
          if (cancelledByUser || isExportCancelled(err)) return { status: "cancelled" };
          throw err;
        } finally {
          cleanup();
        }
      })();

      return { promise, cancel };
    },
  };
}

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createProjectExporter,
  exportErrorText,
  exportFilename,
  exportProgressPercent,
  exportProgressText,
  FILE_DOWNLOAD_PROGRESS_EVENT,
  isExportCancelled,
} from "./projectExport.js";
import { createServiceClient } from "./service/client.js";

test("exportFilename appends .marasi once and sanitizes path separators", () => {
  assert.equal(exportFilename("acme"), "acme.marasi");
  assert.equal(exportFilename("acme.marasi"), "acme.marasi");
  assert.equal(exportFilename("ACME.MARASI"), "ACME.MARASI".replace(/\.MARASI$/i, ".marasi"));
  assert.equal(exportFilename("  team/demo  "), "team-demo.marasi");
  assert.equal(exportFilename(""), "project.marasi");
  assert.equal(exportFilename(null), "project.marasi");
});

test("exportProgressText and exportProgressPercent describe each phase", () => {
  assert.equal(exportProgressText(null), "Preparing snapshot…");
  assert.equal(exportProgressPercent(null), undefined);

  assert.equal(exportProgressText({ phase: "connecting", received: 0, total: -1 }), "Preparing snapshot…");
  assert.equal(exportProgressPercent({ phase: "connecting", received: 0, total: -1 }), undefined);

  const known = { phase: "downloading", received: 5 * 1024 * 1024, total: 10 * 1024 * 1024 };
  assert.equal(exportProgressText(known), "Exporting… 5.0 MB / 10.0 MB");
  assert.equal(exportProgressPercent(known), 50);

  const unknown = { phase: "downloading", received: 2 * 1024 * 1024, total: -1 };
  assert.equal(exportProgressText(unknown), "Exporting… 2.0 MB");
  assert.equal(exportProgressPercent(unknown), undefined);

  assert.equal(exportProgressText({ phase: "sharing", received: 100, total: 100 }), "Opening share sheet…");
  assert.equal(exportProgressPercent({ phase: "sharing", received: 100, total: 100 }), undefined);
});

test("exportErrorText turns coded Go and service errors into user-facing messages", () => {
  assert.equal(isExportCancelled(new Error("downloading file: download_cancelled: context canceled")), true);
  assert.equal(isExportCancelled(new Error("other")), false);

  assert.match(exportErrorText(new Error("downloading file: project_changed: switched")), /Another project is now open/);
  assert.match(exportErrorText(new Error("choosing where to save: save_dialog_unavailable: server mode")), /server mode.*marasi project export/);
  assert.match(exportErrorText(new Error("downloading file: download_not_found: 404 Not Found")), /doesn't support project export/);
  assert.match(exportErrorText(new Error("downloading file: download_unauthorized: 401")), /Authentication failed/);
  assert.match(exportErrorText(new Error("downloading file: download_interrupted: unexpected EOF")), /No partial file was saved/);
  assert.match(exportErrorText(new Error("downloading file: download_unreachable: connection refused")), /Couldn't reach/);
  assert.equal(exportErrorText(new Error("writing file: download_write_failed: disk full")), "Couldn't save the file: disk full");
  assert.equal(exportErrorText(new Error("something unexpected")), "Couldn't export the project.");
});

function makeClient(statusResponse) {
  const client = createServiceClient({
    fetch: async (url) => {
      assert.ok(url.endsWith("/service/status"), `unexpected fetch ${url}`);
      return {
        ok: true,
        status: 200,
        headers: new Headers({ "content-type": "application/json" }),
        text: async () => JSON.stringify(statusResponse),
      };
    },
    EventSource: class {},
  });
  client.use({ url: "http://127.0.0.1:41234", password: "pw-secret" });
  return client;
}

test("createProjectExporter streams with auth and project token, forwards matching progress, and returns exported", async () => {
  const client = makeClient({ project: "/p/acme.marasi", project_token: "run.9" });
  let listener = null;
  let unsubscribed = false;
  let receivedReq = null;
  const seenProgress = [];

  const exporter = createProjectExporter({
    client,
    makeId: () => "tx-42",
    subscribeProgress: (event, fn) => {
      assert.equal(event, FILE_DOWNLOAD_PROGRESS_EVENT);
      listener = fn;
      return () => {
        unsubscribed = true;
      };
    },
    cancelDownload: () => {},
    downloadFileAs: async (req) => {
      receivedReq = req;
      listener({ transferId: "other-tx", phase: "downloading", received: 1, total: 2 });
      listener({ transferId: "tx-42", phase: "downloading", received: 512, total: 1024 });
      return "/Users/r/Downloads/acme.marasi";
    },
  });

  const { promise } = exporter.start({
    name: "acme",
    path: "/p/acme.marasi",
    onProgress: (p) => seenProgress.push(p),
  });
  const result = await promise;

  assert.deepEqual(result, {
    status: "exported",
    path: "/Users/r/Downloads/acme.marasi",
    filename: "acme.marasi",
  });
  assert.deepEqual(receivedReq, {
    transferId: "tx-42",
    title: "Export Project",
    defaultName: "acme.marasi",
    filterName: "Marasi Project (*.marasi)",
    filterPattern: "*.marasi",
    url: "http://127.0.0.1:41234/project/export",
    password: "pw-secret",
    headers: { "X-Marasi-Project-Token": "run.9" },
  });
  assert.deepEqual(seenProgress, [{ transferId: "tx-42", phase: "downloading", received: 512, total: 1024 }]);
  assert.equal(unsubscribed, true);
});

test("createProjectExporter refuses before dialog if another project is open on the service", async () => {
  const client = makeClient({ project: "/p/other.marasi", project_token: "run.2" });
  let downloadCalled = false;

  const exporter = createProjectExporter({
    client,
    subscribeProgress: () => () => {},
    cancelDownload: () => {},
    downloadFileAs: async () => {
      downloadCalled = true;
      return "/tmp/x.marasi";
    },
  });

  const { promise } = exporter.start({ name: "acme", path: "/p/acme.marasi" });
  await assert.rejects(promise, (err) => err.code === "project_changed");
  assert.equal(downloadCalled, false);
});

test("createProjectExporter returns cancelled on dialog cancel or explicit cancel()", async () => {
  const client = makeClient({ project: "/p/acme.marasi", project_token: "run.1" });

  // Quiet dialog cancel (returns "")
  const exporter1 = createProjectExporter({
    client,
    subscribeProgress: () => () => {},
    cancelDownload: () => {},
    downloadFileAs: async () => "",
  });
  assert.deepEqual(await exporter1.start({ name: "acme", path: "/p/acme.marasi" }).promise, { status: "cancelled" });

  // Explicit mid-stream cancel
  const cancelledIds = [];
  let rejectDownload;
  const exporter2 = createProjectExporter({
    client,
    makeId: () => "tx-cancel",
    subscribeProgress: () => () => {},
    cancelDownload: (id) => {
      cancelledIds.push(id);
      rejectDownload(new Error("downloading file: download_cancelled: context canceled"));
    },
    downloadFileAs: () => new Promise((_, reject) => (rejectDownload = reject)),
  });
  const run = exporter2.start({ name: "acme", path: "/p/acme.marasi" });
  await new Promise((r) => setTimeout(r, 0));
  run.cancel();
  assert.deepEqual(await run.promise, { status: "cancelled" });
  assert.deepEqual(cancelledIds, ["tx-cancel"]);
});

test("createProjectExporter cancels in-flight Go download and returns superseded when connection switches", async () => {
  const client = makeClient({ project: "/p/acme.marasi", project_token: "run.1" });
  const cancelledIds = [];
  let rejectDownload;

  const exporter = createProjectExporter({
    client,
    makeId: () => "tx-switch",
    subscribeProgress: () => () => {},
    cancelDownload: (id) => {
      cancelledIds.push(id);
      rejectDownload(new Error("downloading file: download_cancelled: context canceled"));
    },
    downloadFileAs: () => new Promise((_, reject) => (rejectDownload = reject)),
  });

  const run = exporter.start({ name: "acme", path: "/p/acme.marasi" });
  await new Promise((r) => setTimeout(r, 0));
  client.use({ url: "http://127.0.0.1:55555", password: "other" });

  assert.deepEqual(await run.promise, { status: "superseded" });
  assert.deepEqual(cancelledIds, ["tx-switch"]);
});

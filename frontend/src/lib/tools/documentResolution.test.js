import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { serviceError, superseded, unreachable } from "../service/errors.js";
import {
  createDocumentResolution,
  formatDocumentError,
  toastDocumentError,
} from "./documentResolution.js";

test("formatDocumentError strips HTTP routes/codes and toastDocumentError skips superseded errors", () => {
  const withBody = serviceError({
    method: "POST",
    path: "/documents/client/marasi-app",
    status: 500,
    body: { error: "internal", message: "Disk full" },
  });
  assert.equal(formatDocumentError(withBody, "drawing"), "Disk full");

  const bareHttp = serviceError({
    method: "DELETE",
    path: "/documents/client/marasi-app/doc-1",
    status: 502,
    body: null,
  });
  assert.equal(formatDocumentError(bareHttp, "drawing"), "");

  const tooBigImg = serviceError({
    method: "POST",
    path: "/documents/client/marasi-app/doc-1/attachments",
    status: 413,
    body: { error: "attachment_too_large", message: "Too large" },
  });
  assert.equal(formatDocumentError(tooBigImg, "drawing"), "Image exceeds 20 MiB limit");
  assert.equal(formatDocumentError(tooBigImg, "recipe"), "Input exceeds 20 MiB limit");

  const net = unreachable("http://127.0.0.1:8080/documents/client/marasi-app");
  assert.equal(formatDocumentError(net), "Couldn't reach 127.0.0.1:8080");

  const toasts = [];
  const toastStore = { trigger: (t) => toasts.push(t) };

  toastDocumentError(toastStore, "Duplicate failed", superseded("POST /documents/client/marasi-app"));
  assert.equal(toasts.length, 0, "superseded error produces no toast");

  toastDocumentError(toastStore, "Duplicate failed", bareHttp, "drawing");
  assert.equal(toasts.length, 1);
  assert.equal(toasts[0].message, "Duplicate failed");

  toastDocumentError(toastStore, "Duplicate failed", withBody, "drawing");
  assert.equal(toasts.length, 2);
  assert.equal(toasts[1].message, "Duplicate failed: Disk full");
});

test("createDocumentResolution tracks activeAction across async actions and formats conflict/error toasts", async () => {
  const toasts = [];
  const toastStore = { trigger: (t) => toasts.push(t) };
  let flushed = 0;
  let releaseKeep;
  const keepGate = new Promise((resolve) => (releaseKeep = resolve));

  const documents = {
    keepMine: async () => {
      await keepGate;
      return {
        ok: false,
        conflict: true,
        error: serviceError({
          method: "PUT",
          path: "/documents/client/marasi-app/d1",
          status: 412,
          body: { error: "revision_conflict", message: "mismatch" },
        }),
      };
    },
    loadTheirs: async () => {
      throw serviceError({
        method: "GET",
        path: "/documents/client/marasi-app/d1",
        status: 500,
        body: { error: "db_error", message: "Database busy" },
      });
    },
    saveMineAsCopy: async () => ({ ok: true }),
    saveDetachedAsNew: async () => ({ ok: true }),
    discardDetached: () => {},
  };

  const resolution = createDocumentResolution({
    documents,
    kindName: "drawing",
    toastStore,
    getCurrent: () => ({ id: "d1" }),
    flush: () => {
      flushed++;
    },
  });

  assert.equal(get(resolution.activeAction), null);

  const pendingKeep = resolution.keepMine();
  assert.equal(get(resolution.activeAction), "keep");
  assert.equal(flushed, 1);

  releaseKeep();
  await pendingKeep;
  assert.equal(get(resolution.activeAction), null);
  assert.equal(toasts.at(-1).message, "Changed again on another client");

  await resolution.loadTheirs();
  assert.equal(get(resolution.activeAction), null);
  assert.equal(toasts.at(-1).message, "Load theirs failed: Database busy");
});

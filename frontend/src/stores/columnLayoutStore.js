// The Ledger's column layouts over the Go app config bindings
// (marasi_appconfig.yaml `ledger_column_layout`), one for the desktop and
// one for the phone (docs/adr/2026-12-01-column-layout-is-app-wide-per-form-factor.md).
// The logic is in createColumnLayout.js and lib/ledger/columnLayout.js, so
// tests load without bindings.
import {
  GetLedgerColumnLayout,
  SetLedgerColumnLayout,
} from "../lib/bindings/github.com/tfkr-ae/marasi-app/app.js";
import {
  defaultLayout,
  defaultPhoneLayout,
} from "../lib/ledger/columnLayout.js";
import { createColumnLayout } from "./createColumnLayout.js";

const api = {
  get: (formFactor) => GetLedgerColumnLayout(formFactor),
  set: (formFactor, layout) => SetLedgerColumnLayout(formFactor, layout),
};

export const desktopColumnLayout = createColumnLayout(
  api,
  "desktop",
  defaultLayout,
);
export const phoneColumnLayout = createColumnLayout(
  api,
  "phone",
  defaultPhoneLayout,
);

/** Loads both saved layouts. */
export const readColumnLayouts = () =>
  Promise.all([desktopColumnLayout.read(), phoneColumnLayout.read()]);

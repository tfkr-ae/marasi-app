// A desktop whose web view can't be kept from connecting by itself
// (InterfacesBlocked) opens no interface, and says why.
import assert from "node:assert/strict";

const WHY = "Needs macOS 13.3 or later";
export const env = { MARASI_INTERFACES_BLOCKED: WHY };

export default async function (t, report) {
  await t.install(t.folder("example"));
  await t.click("[data-testid=interface-tile]", "Example");
  await report.check("an interface doesn't open where it can't be kept offline, and says why", async () => {
    await t.shows("[data-testid=interface-stopped]", `Interface not opened: ${WHY}`);
    assert.equal(await t.page.evaluate("document.querySelectorAll('[data-testid=interface-frame]').length"), 0);
  });
}

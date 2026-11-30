import { test } from "node:test";
import assert from "node:assert/strict";
import { drawerShareOf } from "./createArmoryStore.js";

// The drawer's share of the workspace, for a page whose workspace is 800 px
// tall and whose traffic section is `traffic` px (0 while it is measuring).
function share(split, { trafficOpen = true, traffic = 240 } = {}) {
  return drawerShareOf(split, { trafficOpen, trafficHeight: traffic, workspaceHeight: 800 });
}

test("until it is dragged, the drawer covers exactly the open traffic section", () => {
  assert.equal(share(null, { traffic: 240 }), 0.3);
  assert.equal(share(null, { traffic: 400 }), 0.5);
});

test("with the traffic section folded, the drawer opens at 38 % of the workspace", () => {
  assert.equal(share(null, { trafficOpen: false, traffic: 30 }), 0.38);
});

test("a dragged share holds whatever the traffic section", () => {
  assert.equal(share(0.7, { traffic: 240 }), 0.7);
  assert.equal(share(0.7, { trafficOpen: false }), 0.7);
});

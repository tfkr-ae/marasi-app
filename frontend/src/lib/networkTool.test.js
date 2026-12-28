import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { createNetworkTool } from "./networkTool.js";

test("a tool shows once the network is open for it, and only if it is still on screen", async () => {
  const uses = [];
  const network = {
    use() {
      const use = { over: false, done: () => (use.over = true) };
      use.ready = new Promise((resolve) => (use.open = resolve));
      uses.push(use);
      return use;
    },
  };
  const turn = () => new Promise(setImmediate);
  const tool = createNetworkTool(network);
  tool.show("interact");
  tool.show("interact");
  assert.equal(uses.length, 1);
  tool.show("cyberchef");
  assert.deepEqual(uses.map(({ over }) => over), [true, false]);
  uses[0].open();
  await turn();
  assert.equal(get(tool), null, "Interactsh was left before the network opened");
  uses[1].open();
  await turn();
  assert.equal(get(tool), "cyberchef");
  tool.show(null);
  assert.deepEqual([get(tool), uses[1].over], [null, true]);
});

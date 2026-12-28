// What starts with the project, over a device that keeps what it is told
// (app_interface_start_test.go has the Go side). On mock time.
import assert from "node:assert/strict";
import { get, writable } from "svelte/store";
import { timed } from "../lib/testTime.js";
import { createInterfaceStarts, PROVEN_MS, REPORT_MS, startsWithProject } from "./createInterfaceStarts.js";

const NOTES = "acme/notes";
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function setup() {
  const device = {
    on: [],
    off: [],
    held: [],
    reports: [],
    refuse: false,
    read: async () => ({ on: [...device.on], off: [...device.off], held: [...device.held] }),
    turn: async (id, on) => {
      device.on = on ? [id] : [];
      device.off = on ? [] : [id];
      if (on) device.held = [];
      return device.read();
    },
    release: async () => {
      device.held = [];
      return device.read();
    },
    report: async (starting, running) => {
      if (device.refuse) throw new Error("disk full");
      device.reports.push([starting, running]);
    },
  };
  const visible = writable(true);
  return { device, visible, starts: createInterfaceStarts(device, visible) };
}

timed("nothing starts before it is known what does, nor what is off or held", async () => {
  const { device, starts } = setup();
  const does = (agreed = true) => startsWithProject(get(starts), NOTES, agreed);
  assert.equal(does(), false);
  device.held = [NOTES];
  await starts.read();
  assert.equal(does(), false);
  await starts.release(NOTES);
  // Its approval has to have said so, or the researcher turned it on.
  assert.deepEqual([does(), does(false)], [true, false]);
  await starts.turn(NOTES, true);
  assert.equal(does(false), true);
  await starts.turn(NOTES, false);
  assert.equal(does(), false);
});

timed("the device hears of one before it starts, and is told again once the page answered beside it", async () => {
  const { device, starts } = setup();
  const end = await starts.begin(NOTES);
  assert.deepEqual(device.reports, [[[NOTES], [NOTES]]]);
  await wait(PROVEN_MS + 10);
  assert.deepEqual(device.reports.at(-1), [[], [NOTES]]);
  const before = device.reports.length;
  await wait(3 * REPORT_MS + 100);
  assert.equal(device.reports.length, before + 3);
  end();
  await wait(10);
  assert.deepEqual(device.reports.at(-1), [[], []]);
  const ended = device.reports.length;
  await wait(3 * REPORT_MS);
  assert.equal(device.reports.length, ended);
});

timed("a hidden page says it runs none, and says so again once shown", async () => {
  const { device, visible, starts } = setup();
  await starts.begin(NOTES);
  await wait(PROVEN_MS + 10);
  visible.set(false);
  await wait(10);
  const hidden = device.reports.length;
  assert.deepEqual(device.reports.at(-1), [[], []]);
  await wait(3 * REPORT_MS);
  assert.equal(device.reports.length, hidden);
  visible.set(true);
  await wait(10);
  assert.deepEqual(device.reports.at(-1), [[], [NOTES]]);
});

timed("another project in the same page calls off the first one's, and only then reads", async () => {
  const { device, starts } = setup();
  const end = await starts.begin(NOTES);
  const { read } = device;
  device.read = () => (device.reports.push("read"), read());
  await starts.read();
  assert.deepEqual(device.reports.slice(1), [[[], []], "read"]);
  end();
  await wait(PROVEN_MS + 10);
  assert.equal(device.reports.length, 3);
});

timed("one still starting as the page is hidden isn't held for that, but one that starts hidden is guarded", async () => {
  const { device, visible, starts } = setup();
  await starts.begin(NOTES);
  visible.set(false);
  await wait(10);
  assert.deepEqual(device.reports.at(-1), [[], []]);
  await starts.begin("acme/map");
  assert.deepEqual(device.reports.at(-1), [["acme/map"], []]);
  visible.set(true);
  await wait(10);
  assert.deepEqual(device.reports.at(-1), [[NOTES, "acme/map"], [NOTES, "acme/map"]]);
});

timed("one the device couldn't save doesn't start", async () => {
  const { device, starts } = setup();
  device.refuse = true;
  await assert.rejects(starts.begin(NOTES), /disk full/);
  device.refuse = false;
  await starts.begin("acme/map");
  assert.deepEqual(device.reports, [[["acme/map"], ["acme/map"]]]);
});

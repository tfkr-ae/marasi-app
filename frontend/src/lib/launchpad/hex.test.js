import { test } from "node:test";
import assert from "node:assert/strict";
import { hexProblem, hexToBytes, layHex, layoutChanges, readable, tidyHex } from "./hex.js";

const bytes = (...list) => Uint8Array.from(list);

test("hex reads with any spacing and line breaks between bytes, in either case", () => {
  assert.deepEqual(hexToBytes("47 45\n\n  54\t0D0a\r\nfF"), bytes(0x47, 0x45, 0x54, 0x0d, 0x0a, 0xff));
  assert.deepEqual(hexToBytes(""), bytes());
  assert.deepEqual(hexToBytes(" \n"), bytes());
});

test("a byte with one digit isn't finished, also when another one has the same", () => {
  assert.equal(hexToBytes("47 4"), null);
  assert.equal(hexProblem("47 4"), "Unfinished hex");
  // Taken together, the digits between them would all move by one.
  assert.equal(hexToBytes("4 0d 0a 7"), null);
  assert.equal(hexProblem("4 0d 0a 7"), "Unfinished hex");
});

test("anything but hex digits and spaces is no hex", () => {
  for (const text of ["4g", "0x47", "47,45", "é"]) {
    assert.equal(hexToBytes(text), null, text);
    assert.equal(hexProblem(text), "Not hex", text);
  }
  assert.equal(hexProblem("47 45"), null);
});

test("bytes are laid out in rows, and read back the same", () => {
  assert.equal(layHex(bytes(0, 0x0a, 0xff), 2), "00 0a\nff");
  assert.equal(layHex(bytes(0, 0x0a), 2), "00 0a");
  assert.equal(layHex(bytes(), 16), "");
  const all = Uint8Array.from({ length: 256 }, (_, i) => i);
  assert.equal(layHex(all, 16).split("\n").length, 16);
  assert.deepEqual(hexToBytes(layHex(all, 16)), all);
  assert.deepEqual(hexToBytes(layHex(all, 8)), all);
});

test("pasted hex may break inside a byte; what isn't whole hex is pasted as it is", () => {
  assert.equal(tidyHex("4 7 4\n5"), "47 45");
  assert.equal(tidyHex("4745540d"), "47 45 54 0d");
  assert.equal(tidyHex("474"), "474");
  assert.equal(tidyHex("GET /"), "GET /");
});

test("laying out again changes only the space between bytes", () => {
  const apply = (text, changes) => {
    let out = "";
    let at = 0;
    for (const { from, to, insert } of changes) {
      assert.match(text.slice(from, to), /^\s*$/);
      out += text.slice(at, from) + insert;
      at = to;
    }
    return out + text.slice(at);
  };
  for (const [text, per, laid] of [
    ["47 45 54\n0d", 2, "47 45\n54 0d"],
    ["4745540d", 16, "47 45 54 0d"],
    ["  47\n\n45 \n", 16, "47 45"],
    ["47 45\n54", 2, "47 45\n54"],
    ["\n", 2, ""],
  ]) assert.equal(apply(text, layoutChanges(text, per)), laid);
  assert.deepEqual(layoutChanges("47 45\n54", 2), []);
  assert.deepEqual(layoutChanges("47 4", 2), []);
  assert.deepEqual(layoutChanges("474g", 2), []);
});

test("readable characters show as themselves, the others as a dot", () => {
  assert.equal(readable(bytes(0x47, 0x20, 0x7e, 0x0d, 0x7f, 0xc3)), "G ~···");
});

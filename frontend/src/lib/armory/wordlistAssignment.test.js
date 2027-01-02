import { test } from "node:test";
import assert from "node:assert/strict";
import {
  LEGACY_HARPOON_HINT,
  defaultRunSettings,
  formatValidationError,
  formatWordlistSize,
  normalizeRunSettings,
  resolveWireWordlists,
  switchAttackType,
  switchHarpoonMode,
  syncWordlistAssignments,
} from "./wordlistAssignment.js";

const pos = (index, location, fallback = "") => ({ index, location, fallback });

test("formatWordlistSize formats byte counts cleanly without line-count estimates", () => {
  assert.equal(formatWordlistSize(0), "0 B");
  assert.equal(formatWordlistSize(512), "512 B");
  assert.equal(formatWordlistSize(1023), "1023 B");
  assert.equal(formatWordlistSize(1434), "1.4 KB");
  assert.equal(formatWordlistSize(14_889_779), "14.2 MB");
  assert.equal(formatWordlistSize(null), "0 B");
  assert.equal(formatWordlistSize(undefined), "0 B");
  assert.equal(formatWordlistSize(-5), "0 B");
  assert.equal(formatWordlistSize(Number.NaN), "0 B");
});

test("formatValidationError maps legacy harpoon single-wordlist refusal only for distinct per-position wordlists", () => {
  assert.equal(
    formatValidationError(new Error("harpoon requires exactly one wordlist"), {
      attackType: "harpoon",
      wireWordlists: ["ids.txt", "roles.txt"],
    }),
    LEGACY_HARPOON_HINT,
  );
  assert.equal(
    formatValidationError("invalid_armory_request: harpoon requires exactly one wordlist", {
      attackType: "harpoon",
      wireWordlists: ["ids.txt", "roles.txt"],
    }),
    LEGACY_HARPOON_HINT,
  );
  // Zero wordlists or incomplete per-position assignments keep the raw error.
  assert.equal(
    formatValidationError("harpoon requires exactly one wordlist", {
      attackType: "harpoon",
      wireWordlists: [],
    }),
    "harpoon requires exactly one wordlist",
  );
  assert.equal(
    formatValidationError("harpoon requires exactly one wordlist", {
      attackType: "harpoon",
      wireWordlists: ["ids.txt", ""],
    }),
    "harpoon requires exactly one wordlist",
  );
  // Other attack types and other errors pass through untouched.
  assert.equal(
    formatValidationError("broadside requires exactly one wordlist", {
      attackType: "broadside",
      wireWordlists: ["ids.txt", "roles.txt"],
    }),
    "broadside requires exactly one wordlist",
  );
  assert.equal(
    formatValidationError("missing Host header", {
      attackType: "harpoon",
      wireWordlists: ["ids.txt", "roles.txt"],
    }),
    "missing Host header",
  );
  assert.equal(formatValidationError("", { attackType: "harpoon", wireWordlists: [] }), "");
});

test("resolveWireWordlists handles broadside and single-wordlist harpoon", () => {
  const positions = [pos(0, "query: id", "42"), pos(1, "cookie: role", "user")];

  assert.deepEqual(
    resolveWireWordlists({ attackType: "broadside", positions, sharedWordlist: "sqli.txt" }),
    {
      wireWordlists: ["sqli.txt"],
      perPosition: false,
      resolvedByPosition: [],
      missingCount: 0,
      collapsed: false,
    },
  );
  assert.deepEqual(
    resolveWireWordlists({ attackType: "broadside", positions, sharedWordlist: "" }),
    {
      wireWordlists: [],
      perPosition: false,
      resolvedByPosition: [],
      missingCount: 1,
      collapsed: false,
    },
  );
  assert.deepEqual(
    resolveWireWordlists({
      attackType: "harpoon",
      positions,
      sharedWordlist: "sqli.txt",
      perPositionWordlists: { 0: "ids.txt", 1: "roles.txt" },
      harpoonPerPosition: false,
    }),
    {
      wireWordlists: ["sqli.txt"],
      perPosition: false,
      resolvedByPosition: [],
      missingCount: 0,
      collapsed: false,
    },
  );
});

test("resolveWireWordlists handles per-position harpoon, fallback to shared, collapsing, and missing counts", () => {
  const positions = [pos(0, "query: id", "42"), pos(1, "cookie: role", "user")];

  // Distinct per-position wordlists stay expanded.
  assert.deepEqual(
    resolveWireWordlists({
      attackType: "harpoon",
      positions,
      sharedWordlist: "sqli.txt",
      perPositionWordlists: { 0: "ids.txt", 1: "roles.txt" },
      harpoonPerPosition: true,
    }),
    {
      wireWordlists: ["ids.txt", "roles.txt"],
      perPosition: true,
      resolvedByPosition: ["ids.txt", "roles.txt"],
      missingCount: 0,
      collapsed: false,
    },
  );

  // Unassigned slot falls back to sharedWordlist; distinct from slot 0.
  assert.deepEqual(
    resolveWireWordlists({
      attackType: "harpoon",
      positions,
      sharedWordlist: "sqli.txt",
      perPositionWordlists: { 0: "ids.txt" },
      harpoonPerPosition: true,
    }),
    {
      wireWordlists: ["ids.txt", "sqli.txt"],
      perPosition: true,
      resolvedByPosition: ["ids.txt", "sqli.txt"],
      missingCount: 0,
      collapsed: false,
    },
  );

  // All positions identical collapses to [first] with collapsed: true.
  assert.deepEqual(
    resolveWireWordlists({
      attackType: "harpoon",
      positions,
      sharedWordlist: "",
      perPositionWordlists: { 0: "sqli.txt", 1: "sqli.txt" },
      harpoonPerPosition: true,
    }),
    {
      wireWordlists: ["sqli.txt"],
      perPosition: true,
      resolvedByPosition: ["sqli.txt", "sqli.txt"],
      missingCount: 0,
      collapsed: true,
    },
  );

  // Single position with one wordlist is not marked collapsed.
  assert.deepEqual(
    resolveWireWordlists({
      attackType: "harpoon",
      positions: [positions[0]],
      sharedWordlist: "",
      perPositionWordlists: { 0: "sqli.txt" },
      harpoonPerPosition: true,
    }),
    {
      wireWordlists: ["sqli.txt"],
      perPosition: true,
      resolvedByPosition: ["sqli.txt"],
      missingCount: 0,
      collapsed: false,
    },
  );

  // Missing positions are reported cleanly.
  assert.deepEqual(
    resolveWireWordlists({
      attackType: "harpoon",
      positions,
      sharedWordlist: "",
      perPositionWordlists: { 0: "ids.txt" },
      harpoonPerPosition: true,
    }),
    {
      wireWordlists: ["ids.txt", ""],
      perPosition: true,
      resolvedByPosition: ["ids.txt", ""],
      missingCount: 1,
      collapsed: false,
    },
  );

  // Zero positions produces empty wire wordlists.
  assert.deepEqual(
    resolveWireWordlists({
      attackType: "harpoon",
      positions: [],
      sharedWordlist: "sqli.txt",
      perPositionWordlists: { 0: "ids.txt" },
      harpoonPerPosition: true,
    }),
    {
      wireWordlists: [],
      perPosition: true,
      resolvedByPosition: [],
      missingCount: 0,
      collapsed: false,
    },
  );
});

test("resolveWireWordlists handles tandem and maelstrom without falling back to sharedWordlist", () => {
  const positions = [pos(0, "query: user", "alice"), pos(1, "query: pass", "secret")];

  for (const attackType of ["tandem", "maelstrom"]) {
    assert.deepEqual(
      resolveWireWordlists({
        attackType,
        positions,
        sharedWordlist: "ignored.txt",
        perPositionWordlists: { 0: "users.txt", 1: "passwords.txt" },
      }),
      {
        wireWordlists: ["users.txt", "passwords.txt"],
        perPosition: true,
        resolvedByPosition: ["users.txt", "passwords.txt"],
        missingCount: 0,
        collapsed: false,
      },
    );

    assert.deepEqual(
      resolveWireWordlists({
        attackType,
        positions,
        sharedWordlist: "ignored.txt",
        perPositionWordlists: { 0: "users.txt" },
      }),
      {
        wireWordlists: ["users.txt", ""],
        perPosition: true,
        resolvedByPosition: ["users.txt", ""],
        missingCount: 1,
        collapsed: false,
      },
    );
  }
});

test("syncWordlistAssignments tracks markers across insertions, deletions, edits, and renames", () => {
  const p0 = pos(0, "query: id", "42");
  const p1 = pos(1, "cookie: role", "member");

  // Insert a new position before #0: existing assignments shift to #1 and #2.
  const inserted = [pos(0, "query: q", "hello"), pos(1, "query: id", "42"), pos(2, "cookie: role", "member")];
  assert.deepEqual(syncWordlistAssignments([p0, p1], inserted, { 0: "ids.txt", 1: "roles.txt" }), {
    1: "ids.txt",
    2: "roles.txt",
  });

  // Delete #0: #1 shifts to #0 and keeps roles.txt.
  const deleted = [pos(0, "cookie: role", "member")];
  assert.deepEqual(syncWordlistAssignments([p0, p1], deleted, { 0: "ids.txt", 1: "roles.txt" }), {
    0: "roles.txt",
  });

  // Edit fallback value in-place: location match preserves assignment.
  const editedFallback = [pos(0, "query: id", "999"), pos(1, "cookie: role", "member")];
  assert.deepEqual(syncWordlistAssignments([p0, p1], editedFallback, { 0: "ids.txt", 1: "roles.txt" }), {
    0: "ids.txt",
    1: "roles.txt",
  });

  // Rename parameter in-place: 0-based index fallback preserves assignment.
  const renamed = [pos(0, "query: customer_id", "999"), pos(1, "cookie: role", "member")];
  assert.deepEqual(syncWordlistAssignments([p0, p1], renamed, { 0: "ids.txt", 1: "roles.txt" }), {
    0: "ids.txt",
    1: "roles.txt",
  });

  // Editing an unassigned slot with the same location does not steal another slot's wordlist.
  const dupPrev = [pos(0, "query: tag", "a"), pos(1, "query: tag", "b")];
  const dupNext = [pos(0, "query: tag", "a-edited"), pos(1, "query: tag", "b")];
  assert.deepEqual(syncWordlistAssignments(dupPrev, dupNext, { 1: "tags.txt" }), {
    1: "tags.txt",
  });

  // Removing all markers clears assignments.
  assert.deepEqual(syncWordlistAssignments([p0, p1], [], { 0: "ids.txt", 1: "roles.txt" }), {});
});

test("switchHarpoonMode seeds unassigned slots from sharedWordlist and preserves assignments switching back", () => {
  const positions = [pos(0, "query: id", "42"), pos(1, "cookie: role", "member")];

  const toPerPos = switchHarpoonMode(
    { sharedWordlist: "sqli.txt", perPositionWordlists: { 0: "ids.txt" } },
    positions,
    true,
  );
  assert.deepEqual(toPerPos, {
    harpoonPerPosition: true,
    sharedWordlist: "sqli.txt",
    perPositionWordlists: { 0: "ids.txt", 1: "sqli.txt" },
  });

  // Switching back to One for all preserves perPositionWordlists and seeds empty sharedWordlist.
  const toShared = switchHarpoonMode(
    { sharedWordlist: "", perPositionWordlists: { 0: "ids.txt", 1: "roles.txt" } },
    positions,
    false,
  );
  assert.deepEqual(toShared, {
    harpoonPerPosition: false,
    sharedWordlist: "ids.txt",
    perPositionWordlists: { 0: "ids.txt", 1: "roles.txt" },
  });
});

test("switchAttackType preserves compatible assignments across all attack types", () => {
  const positions = [pos(0, "query: id", "42"), pos(1, "cookie: role", "member")];

  // tandem -> broadside seeds sharedWordlist when empty while keeping perPositionWordlists.
  const toBroadside = switchAttackType(
    { sharedWordlist: "", perPositionWordlists: { 0: "ids.txt", 1: "roles.txt" }, harpoonPerPosition: false },
    positions,
    "broadside",
  );
  assert.deepEqual(toBroadside, {
    attackType: "broadside",
    sharedWordlist: "ids.txt",
    perPositionWordlists: { 0: "ids.txt", 1: "roles.txt" },
    harpoonPerPosition: false,
  });

  // broadside -> maelstrom keeps perPositionWordlists intact.
  const toMaelstrom = switchAttackType(toBroadside, positions, "maelstrom");
  assert.deepEqual(toMaelstrom, {
    attackType: "maelstrom",
    sharedWordlist: "ids.txt",
    perPositionWordlists: { 0: "ids.txt", 1: "roles.txt" },
    harpoonPerPosition: false,
  });
});

test("normalizeRunSettings fills defaults and accepts legacy selectedWordlists shape", () => {
  assert.deepEqual(normalizeRunSettings(null), defaultRunSettings());

  // Legacy single wordlist
  assert.deepEqual(
    normalizeRunSettings({
      attackType: "broadside",
      useHTTPS: false,
      maxConcurrent: 4,
      selectedWordlists: ["words.txt"],
    }),
    {
      attackType: "broadside",
      useHTTPS: false,
      maxConcurrent: 4,
      sharedWordlist: "words.txt",
      perPositionWordlists: { 0: "words.txt" },
      harpoonPerPosition: false,
    },
  );

  // Legacy multi-wordlist harpoon enables harpoonPerPosition
  assert.deepEqual(
    normalizeRunSettings({
      attackType: "harpoon",
      selectedWordlists: ["ids.txt", "roles.txt"],
    }),
    {
      attackType: "harpoon",
      useHTTPS: true,
      maxConcurrent: 10,
      sharedWordlist: "ids.txt",
      perPositionWordlists: { 0: "ids.txt", 1: "roles.txt" },
      harpoonPerPosition: true,
    },
  );

  // New shape does not share mutable perPositionWordlists reference
  const source = {
    attackType: "tandem",
    useHTTPS: true,
    maxConcurrent: 8,
    sharedWordlist: "base.txt",
    perPositionWordlists: { 0: "a.txt", 1: "b.txt" },
    harpoonPerPosition: false,
  };
  const normalized = normalizeRunSettings(source);
  assert.deepEqual(normalized, source);
  normalized.perPositionWordlists[0] = "changed.txt";
  assert.equal(source.perPositionWordlists[0], "a.txt");
});

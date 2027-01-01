import { test } from "node:test";
import assert from "node:assert/strict";
import {
  openingFor,
  openingScreen,
  projectName,
  withFailed,
  withLoadPart,
  withProjectEvent,
  withRecents,
  withSwitched,
} from "./openProgress.js";

// The opening screen's steps as "label:mark" pairs, for compact assertions.
const marks = (state) => openingScreen(state).steps.map((step) => `${step.label}:${step.mark}`);

// The service's project.* events while a project opens, as [name, data].
const target = "/Users/r/acme-portal.marasi";
const opening = (project = target) => ["project.opening", { project }];
const backingUp = (project = target) => ["project.backing_up", { project }];
const upgrading = (migration, applied, total, project = target) => [
  "project.upgrading",
  { project, migration, applied, total },
];
const waiting = (waiting_for, project = target) => ["project.waiting", { project, waiting_for }];
const opened = (project = target) => ["project.opened", { project }];
const openingFailed = (error, project = target) => ["project.opening_failed", { project, error }];

const replay = (state, events) => events.reduce((next, [name, data]) => withProjectEvent(next, name, data), state);
const acme = () => openingFor({ name: "acme-portal", path: target, current: { name: "scratchpad", path: null } });

test("an open starts by checking the project lock, under the project's name and path", () => {
  const screen = openingScreen(acme());

  assert.deepEqual(screen.project, { name: "acme-portal", path: target });
  assert.deepEqual(marks(acme()), ["Locking:current", "Open:todo", "Upgrade:todo", "Wait:todo", "Load:todo"]);
  assert.equal(screen.sentence, "Checking the project lock.");
});

test("the service starting the open means the lock is being taken and the database opened", () => {
  const state = replay(acme(), [opening()]);

  assert.deepEqual(marks(state), ["Lock:done", "Opening:current", "Upgrade:todo", "Wait:todo", "Load:todo"]);
  assert.equal(openingScreen(state).sentence, "Opening the database.");
});

test("backing up before a database upgrade shows Backing up and keeps the upgrade step moving forward", () => {
  const backing = replay(acme(), [opening(), backingUp()]);
  const screen = openingScreen(backing);

  assert.deepEqual(marks(backing), ["Lock:done", "Open:done", "Backing up:current", "Wait:todo", "Load:todo"]);
  assert.equal(screen.backingUp, true);
  assert.equal(screen.upgrade, null);
  assert.equal(screen.sentence, "Backing up the database before upgrading. Keep Marasi open.");
  assert.deepEqual(screen.log, [`project.opening project=${target}`, `project.backing_up project=${target}`]);

  // Moving to upgrading clears backingUp, and a late backing_up never rewinds it.
  const migrated = replay(backing, [upgrading("00022_pair_number.sql", 1, 2), backingUp()]);
  assert.deepEqual(marks(migrated), ["Lock:done", "Open:done", "Upgrading:current", "Wait:todo", "Load:todo"]);
  assert.equal(openingScreen(migrated).backingUp, false);
  assert.deepEqual(openingScreen(migrated).upgrade, { file: "00022_pair_number.sql", applied: 1, total: 2 });
});

test("a database upgrade shows the running migration and how many of the total have applied", () => {
  const first = replay(acme(), [opening(), upgrading("00022_pair_number.sql", 1, 3)]);
  assert.deepEqual(marks(first), ["Lock:done", "Open:done", "Upgrading:current", "Wait:todo", "Load:todo"]);
  assert.equal(openingScreen(first).sentence, "Upgrading the database. Keep Marasi open.");
  assert.deepEqual(openingScreen(first).upgrade, { file: "00022_pair_number.sql", applied: 1, total: 3 });

  const third = replay(first, [upgrading("00023_dashboard_counts.sql", 2, 3), upgrading("00025_launchpad_entry_order.go", 3, 3)]);
  assert.deepEqual(openingScreen(third).upgrade, { file: "00025_launchpad_entry_order.go", applied: 3, total: 3 });
});

test("the service waiting on the open project's work says what it waits for", () => {
  const state = replay(acme(), [
    opening(),
    waiting([
      { kind: "rig", name: "compass" },
      { kind: "work", count: 2 },
      { kind: "checkpoint", id: "c1", type: "request", summary: "GET /login HTTP/1.1" },
    ]),
  ]);

  assert.deepEqual(marks(state), ["Lock:done", "Open:done", "Upgrade:done", "Waiting:current", "Load:todo"]);
  assert.equal(openingScreen(state).sentence, "Waiting for compass, 2 requests, GET /login HTTP/1.1.");
  assert.equal(openingScreen(state).upgrade, null);
});

test("one request waited on reads in the singular", () => {
  const state = replay(acme(), [waiting([{ kind: "work", count: 1 }])]);
  assert.equal(openingScreen(state).sentence, "Waiting for 1 request.");
});

const upToDate = [opening(), opened()];

test("the Load step says which part of the project is loading and how many of the five are done", () => {
  const ready = replay(acme(), upToDate);
  assert.equal(openingScreen(ready).sentence, "Loading traffic.");
  assert.deepEqual(openingScreen(ready).load, { part: "Traffic", done: 0, total: 5 });

  const load = (...parts) => openingScreen(parts.reduce(withLoadPart, ready));
  assert.deepEqual(load("traffic").load, { part: "Traffic", done: 0, total: 5 });
  assert.deepEqual(load("traffic", "extensions").load, { part: "Rigs", done: 1, total: 5 });
  assert.equal(load("traffic", "extensions", "logs").load.part, "Rigs");
  assert.deepEqual(load("traffic", "extensions", "logs", "scope").load, { part: "Scope & checkpoint", done: 2, total: 5 });
  assert.equal(load("traffic", "extensions", "logs", "scope").sentence, "Loading scope & checkpoint.");
  assert.deepEqual(load("scope", "checkpoint", "waypoints", "extension-list").load.done, 2);
  assert.deepEqual(load("test-cases", "findings", "intercept", "armory").load, {
    part: "Findings & test cases",
    done: 3,
    total: 5,
  });
  assert.deepEqual(load("launchpads").load, { part: "Launchpads", done: 4, total: 5 });
  assert.equal(load("launchpads").sentence, "Loading launchpads.");
});

test("a part signalled before the project is open doesn't skip ahead, and parts never move back", () => {
  assert.deepEqual(marks(withLoadPart(acme(), "traffic")), ["Locking:current", "Open:todo", "Upgrade:todo", "Wait:todo", "Load:todo"]);
  const ready = replay(acme(), upToDate);
  assert.equal(openingScreen(["scope", "traffic"].reduce(withLoadPart, ready)).load.part, "Scope & checkpoint");
});

test("events arriving after the service answered never move a step back", () => {
  const state = replay(withSwitched(acme()), [opening(), upgrading("00022_pair_number.sql", 1, 1)]);

  assert.deepEqual(marks(state), ["Lock:done", "Open:done", "Upgrade:done", "Wait:done", "Loading:current"]);
  assert.equal(openingScreen(state).upgrade, null);
});

test("events for another project aren't part of it", () => {
  const other = replay(acme(), [opening("/Users/r/other.marasi"), upgrading("00022_pair_number.sql", 1, 1, "/Users/r/other.marasi")]);
  assert.deepEqual(marks(other), ["Locking:current", "Open:todo", "Upgrade:todo", "Wait:todo", "Load:todo"]);
  assert.deepEqual(openingScreen(other).log, []);
});

test("Details lists the open's events in order, with their fields", () => {
  const state = replay(acme(), [
    opening(),
    upgrading("00022_pair_number.sql", 1, 2),
    waiting([{ kind: "work", count: 2 }]),
    openingFailed("disk full"),
  ]);

  assert.deepEqual(openingScreen(state).log, [
    `project.opening project=${target}`,
    `project.upgrading project=${target} migration=00022_pair_number.sql applied=1 total=2`,
    `project.waiting project=${target} waiting_for=[{"kind":"work","count":2}]`,
    `project.opening_failed project=${target} error=disk full`,
  ]);
});

test("an open by name takes the project's path from the service's first event for that name", () => {
  const state = openingFor({ name: "new-target", path: null, current: { name: "scratchpad", path: null } });
  assert.equal(openingScreen(state).project.path, null);

  const elsewhere = replay(state, [opening("/cfg/projects/other.marasi")]);
  assert.equal(openingScreen(elsewhere).project.path, null);
  const started = replay(state, [opening("/cfg/projects/new-target.marasi")]);
  assert.deepEqual(openingScreen(started).project, { name: "new-target", path: "/cfg/projects/new-target.marasi" });
});

// A locked project as the service client reports it: 409 project_already_open
// renamed to project_locked, with no message.
const lockedError = "POST /project/open: project_locked: HTTP 409";

test("a locked project fails the Lock step as Locked, says it's opened by another instance, and offers Stay in and Try again", () => {
  const state = withFailed(replay(acme(), [opening(), openingFailed(`project already open: ${target}`)]), lockedError);
  const screen = openingScreen(state);

  assert.deepEqual(marks(state), ["Locked:failed", "Open:todo", "Upgrade:todo", "Wait:todo", "Load:todo"]);
  assert.equal(screen.sentence, "The project is opened by another instance.");
  assert.deepEqual(screen.failure, { kind: "locked", error: lockedError });
  assert.deepEqual(screen.actions, { stayIn: "scratchpad", tryAgain: true });
});

test("the service's reason for a failure reaches Details even when it arrives after the refusal", () => {
  const state = replay(withFailed(replay(acme(), [opening()]), lockedError), [openingFailed(`project already open: ${target}`)]);

  assert.deepEqual(openingScreen(state).log, [
    `project.opening project=${target}`,
    lockedError,
    `project.opening_failed project=${target} error=project already open: ${target}`,
  ]);
  assert.deepEqual(marks(state), ["Locked:failed", "Open:todo", "Upgrade:todo", "Wait:todo", "Load:todo"]);
});

test("another failure fails the step that was running, offers Stay in but no Try again, and puts the raw error in the log", () => {
  const error = "POST /project/open: internal_server_error: HTTP 500";
  const state = withFailed(replay(acme(), [opening()]), error);
  const screen = openingScreen(state);

  assert.deepEqual(marks(state), ["Lock:done", "Open:failed", "Upgrade:todo", "Wait:todo", "Load:todo"]);
  assert.equal(screen.sentence, "Couldn't open the project.");
  assert.deepEqual(screen.failure, { kind: "other", error });
  assert.deepEqual(screen.actions, { stayIn: "scratchpad", tryAgain: false });
  assert.equal(screen.log.at(-1), error);
  assert.equal(screen.load.part, null);
});

test("a failed upgrade fails Upgrade, and stops showing upgrade progress", () => {
  const state = withFailed(replay(acme(), [opening(), upgrading("00022_pair_number.sql", 1, 2)]), "migrating: disk full");

  assert.deepEqual(marks(state), ["Lock:done", "Open:done", "Upgrade:failed", "Wait:todo", "Load:todo"]);
  assert.equal(openingScreen(state).upgrade, null);
});

test("newer_marasi_required fails Open with update guidance, schema versions and a Connections action", () => {
  const cause = `${target}: last used by a newer version of Marasi; update Marasi to open it (its database is version 58, and this build supports up to 56)`;
  const error = `POST /project/open: newer_marasi_required: ${cause}`;
  const state = withFailed(replay(acme(), [opening()]), error);
  const screen = openingScreen(state);

  assert.deepEqual(marks(state), ["Lock:done", "Open:failed", "Upgrade:todo", "Wait:todo", "Load:todo"]);
  assert.equal(screen.sentence, "This project was opened in a newer version of Marasi. Update Marasi to open it.");
  assert.deepEqual(screen.failure, {
    kind: "newer-marasi",
    error,
    detail: "Database version 58; this Marasi supports up to version 56.",
  });
  assert.deepEqual(screen.actions, { stayIn: "scratchpad", tryAgain: false, connections: true });

  // Scratchpad at startup uses "The scratchpad" and omits detail when no version range is present.
  const sp = withFailed(openingFor({ name: "scratchpad", scratchpad: true }), "POST /project/open: newer_marasi_required: HTTP 409");
  assert.equal(openingScreen(sp).sentence, "The scratchpad was opened in a newer version of Marasi. Update Marasi to open it.");
  assert.deepEqual(openingScreen(sp).failure, { kind: "newer-marasi", error: "POST /project/open: newer_marasi_required: HTTP 409" });
  assert.deepEqual(openingScreen(sp).actions, { stayIn: null, tryAgain: false, connections: true });
});

test("project_upgrade_failed fails Upgrade and surfaces the restore outcome from codeCause", () => {
  const restoredCause = "database upgrade failed: applying migrations: boom (database restored to pre-upgrade state)";
  const restored = withFailed(
    replay(acme(), [opening(), backingUp()]),
    `POST /project/open: project_upgrade_failed: ${restoredCause}`,
  );
  const restoredScreen = openingScreen(restored);
  assert.deepEqual(marks(restored), ["Lock:done", "Open:done", "Upgrade:failed", "Wait:todo", "Load:todo"]);
  assert.equal(restoredScreen.backingUp, false);
  assert.equal(
    restoredScreen.sentence,
    "Couldn't upgrade the project database. Your database was restored to its pre-upgrade state.",
  );
  assert.equal(restoredScreen.failure.kind, "upgrade-failed");
  assert.equal(restoredScreen.failure.detail, restoredCause);
  assert.deepEqual(restoredScreen.actions, { stayIn: "scratchpad", tryAgain: false });

  const keptCause =
    "database upgrade failed: foreign key check failed (could not restore pre-upgrade backup; untouched copy kept at /tmp/.marasi-upgrade-1/backup.sqlite: permission denied)";
  const kept = withFailed(replay(acme(), [opening()]), `POST /project/open: project_upgrade_failed: ${keptCause}`);
  assert.deepEqual(marks(kept), ["Lock:done", "Open:done", "Upgrade:failed", "Wait:todo", "Load:todo"]);
  assert.equal(
    openingScreen(kept).sentence,
    "Couldn't upgrade the project database, and automatic restore failed. An untouched backup copy was kept on disk.",
  );
  assert.equal(openingScreen(kept).failure.detail, keptCause);

  const backupCause = "database upgrade failed: backing up database before upgrade: database or disk is full";
  const backupFailed = withFailed(replay(acme(), [opening()]), `POST /project/open: project_upgrade_failed: ${backupCause}`);
  assert.equal(
    openingScreen(backupFailed).sentence,
    "Couldn't back up the project database before upgrading. No changes were made.",
  );
  assert.equal(openingScreen(backupFailed).failure.detail, backupCause);

  const bare = withFailed(replay(acme(), [opening()]), "POST /project/open: project_upgrade_failed: HTTP 500");
  assert.equal(openingScreen(bare).sentence, "Couldn't upgrade the project database.");
  assert.equal("detail" in openingScreen(bare).failure, false);
});

// Recent projects as the project store lists them from the service's
// GET /project/list: its named projects, with RFC 3339 modification times.
const cfg = "/Users/r/Library/Application Support/Marasi/projects";
const recent = (name, modifiedAt) => ({ name, path: `${cfg}/${name}.marasi`, modifiedAt });
const recentProjects = [
  recent("build", "2026-10-18T09:12:01.5+04:00"),
  recent("scratchpad", "2026-10-20T08:40:21.123456789+04:00"),
  recent("ai-sec", "2026-10-19T17:03:44.25+04:00"),
  recent("acme-portal", "2026-10-20T07:00:00+04:00"),
  recent("car", "2026-10-01T10:00:00.1Z"),
];
const names = (state) => openingScreen(state).choices.map((choice) => choice.name);

test("the recent projects to pick from leave out the target and the open project, most recent first", () => {
  const state = openingFor({
    name: "acme-portal",
    path: `${cfg}/acme-portal.marasi`,
    current: { name: "scratchpad", path: `${cfg}/scratchpad.marasi` },
  });
  const failed = withRecents(withFailed(state, lockedError), recentProjects);

  assert.deepEqual(names(failed), ["ai-sec", "build", "car"]);
  assert.equal(openingScreen(failed).choices[0].name, "ai-sec");
  assert.equal(openingScreen(failed).choices[0].path, `${cfg}/ai-sec.marasi`);
});

// The moment the opening screen lists recent projects: 08:40:21 at +04.
const now = Date.parse("2026-10-20T04:40:21Z");
const openedTimes = (state) => Object.fromEntries(openingScreen(state).choices.map((choice) => [choice.name, choice.opened]));

test("each recent project says when it was last opened", () => {
  const recents = [
    ...recentProjects,
    recent("old", "2026-08-02T11:00:00+04:00"),
    recent("odd", "last Tuesday"),
  ];
  const state = withRecents(openingFor({ name: "target", path: `${cfg}/target.marasi` }), recents, now);

  assert.deepEqual(openedTimes(state), {
    scratchpad: "Just now",
    "acme-portal": "1 hour ago",
    "ai-sec": "15 hours ago",
    build: "Yesterday",
    car: "2 weeks ago",
    old: "2026-08-02",
    odd: "",
  });
});

test("a project opened a few minutes or days ago, or last week, says so", () => {
  const at = (date) => [recent("p", date)];
  const opened = (date) => openingScreen(withRecents(openingFor({ name: "target" }), at(date), now)).choices[0].opened;

  assert.equal(opened("2026-10-20T08:39:00+04:00"), "1 minute ago");
  assert.equal(opened("2026-10-20T08:20:00+04:00"), "20 minutes ago");
  assert.equal(opened("2026-10-17T08:00:00+04:00"), "3 days ago");
  assert.equal(opened("2026-10-11T08:00:00+04:00"), "Last week");
});

test("a target or open project with no known path is left out of the list by name", () => {
  const state = openingFor({ name: "acme-portal", path: null, current: { name: "scratchpad", path: null } });

  assert.deepEqual(names(withRecents(state, recentProjects)), ["ai-sec", "build", "car"]);
});

test("a project that shares the open project's name elsewhere stays in the list", () => {
  const state = openingFor({
    name: "acme-portal",
    path: `${cfg}/acme-portal.marasi`,
    current: { name: "build", path: "/Users/r/Engagements/build.marasi" },
  });

  assert.deepEqual(names(withRecents(state, recentProjects)), ["scratchpad", "ai-sec", "build", "car"]);
});

test("once the target's database is open the previous project is gone, so a failed load offers Stay in the target", () => {
  const loading = withSwitched(replay(acme(), upToDate));
  const state = withFailed(withLoadPart(loading, "extensions"), "loading extensions: boom");

  assert.deepEqual(marks(state), ["Lock:done", "Open:done", "Upgrade:done", "Wait:done", "Load:failed"]);
  assert.deepEqual(openingScreen(state).actions, { stayIn: "acme-portal", tryAgain: false });
});

test("an open in progress has no failure and offers no actions", () => {
  assert.equal(openingScreen(acme()).failure, null);
  assert.equal(openingScreen(acme()).actions, null);
});

// At startup nothing is open yet, and the app opens the scratchpad first.
const scratchpad = () => openingFor({ name: "scratchpad", scratchpad: true });

test("a locked scratchpad at startup says the scratchpad is opened by another instance, offers Try again but no Stay in, and a project instead", () => {
  const state = withRecents(withFailed(scratchpad(), lockedError), recentProjects);
  const screen = openingScreen(state);

  assert.deepEqual(marks(state), ["Locked:failed", "Open:todo", "Upgrade:todo", "Wait:todo", "Load:todo"]);
  assert.equal(screen.sentence, "The scratchpad is opened by another instance.");
  assert.deepEqual(screen.actions, { stayIn: null, tryAgain: true });
  assert.equal(screen.choicesLabel, "Open a project instead");
  assert.deepEqual(names(state), ["acme-portal", "ai-sec", "build", "car"]);
});

test("any other scratchpad failure at startup says it couldn't open, with the same list and neither Stay in nor Try again", () => {
  const state = withFailed(replay(scratchpad(), [opening(`${cfg}/scratchpad.marasi`)]), "file is not a database (26)");
  const screen = openingScreen(state);

  assert.equal(screen.sentence, "Couldn't open the project.");
  assert.deepEqual(screen.actions, { stayIn: null, tryAgain: false });
  assert.equal(screen.choicesLabel, "Open a project instead");
});

test("with a project open, the list offers another project", () => {
  assert.equal(openingScreen(withFailed(acme(), lockedError)).choicesLabel, "Open another project");
});

test("projectName returns a path's file name without .marasi", () => {
  assert.equal(projectName("/Users/a/projects/acme.marasi"), "acme");
  assert.equal(projectName("C:\\p\\scratchpad.marasi"), "scratchpad");
});

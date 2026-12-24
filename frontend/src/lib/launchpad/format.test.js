import { test } from "node:test";
import assert from "node:assert/strict";
import { durationText, entryLabel, entryLengthText, entryMethodText, entryStatusText, entryTimeText, isRawEntry, responseMillis, shortTime, statusClass } from "./format.js";

test("status colours: pending dimmed, then success, warning, error", () => {
  assert.equal(statusClass(0), "opacity-50");
  assert.equal(statusClass(200), "text-success-500");
  assert.equal(statusClass(500), "text-error-500");
});

// The theme's warning-500 (#ebe280) is unreadable on a light surface.
test("3xx statuses use a darker warning in light mode", () => {
  assert.equal(statusClass(302), "text-warning-800 dark:text-warning-500");
});

test("a stored pair without a response (-1) is dimmed like a pending one", () => {
  assert.equal(statusClass(-1), "opacity-50");
});

test("an entry is labelled with its name, else its path", () => {
  assert.equal(entryLabel({ Name: "Login as admin", Path: "/login?next=/" }), "Login as admin");
  assert.equal(entryLabel({ Name: "", Path: "/login?next=/" }), "/login?next=/");
  // An entry added from a "request" event has no name until the list is read.
  assert.equal(entryLabel({ Path: "/login?next=/" }), "/login?next=/");
});

test("an entry's length shows only once it has a response", () => {
  // Marasi reports an unanswered pair's length as "0".
  assert.equal(entryLengthText({ StatusCode: 0, Length: "0" }), "");
  assert.equal(entryLengthText({ StatusCode: -1, Length: "0" }), "");
  assert.equal(entryLengthText({ StatusCode: 0, Length: "" }), "");
  assert.equal(entryLengthText({ StatusCode: 200, Length: "512" }), "512");
  assert.equal(entryLengthText({ StatusCode: 204, Length: "0" }), "0");
});

test("short time reads as toLocaleTimeString with a 24-hour clock did", () => {
  for (const iso of ["2026-12-05T00:00:00Z", "2026-12-05T09:30:16.123Z", "2026-12-05T13:05:09+04:00", "2026-06-30T23:59:59.999Z"]) {
    assert.equal(shortTime(iso), new Date(iso).toLocaleTimeString([], { hour12: false }), iso);
  }
});

test("short time is blank without a time and says so for a bad one", () => {
  assert.equal(shortTime(""), "");
  assert.equal(shortTime(null), "");
  assert.equal(shortTime("not a time"), "Invalid Date");
});

test("response time runs from requested_at to responded_at, past the millisecond", () => {
  // Marasi writes Go's nanoseconds; Date alone would drop all but three digits.
  assert.equal(responseMillis("2026-12-17T10:00:00.000000000Z", "2026-12-17T10:00:00.184000000Z"), 184);
  const sub = responseMillis("2026-12-17T10:00:00.000100000Z", "2026-12-17T10:00:00.000550000Z");
  assert.ok(Math.abs(sub - 0.45) < 1e-6, String(sub));
  // Across a second, a minute and an offset written either way.
  assert.equal(responseMillis("2026-12-17T10:00:59.900Z", "2026-12-17T10:01:00.150Z"), 250);
  assert.equal(responseMillis("2026-12-17T14:00:00+04:00", "2026-12-17T10:00:05Z"), 5000);
  assert.equal(responseMillis("2026-12-17T10:00:00Z", "2026-12-17T10:00:00.5z"), 500);
});

test("response time is null without both times or when they run backwards", () => {
  assert.equal(responseMillis("2026-12-17T10:00:00Z", null), null);
  assert.equal(responseMillis(undefined, "2026-12-17T10:00:00Z"), null);
  assert.equal(responseMillis("not a time", "2026-12-17T10:00:00Z"), null);
  assert.equal(responseMillis("2026-12-17T10:00:01Z", "2026-12-17T10:00:00Z"), null);
});

test("a response time reads in milliseconds, with a tenth under ten", () => {
  const tenths = (n) => new Intl.NumberFormat([], { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(n);
  const whole = (n) => new Intl.NumberFormat([], { maximumFractionDigits: 0 }).format(n);
  assert.equal(durationText(0), "< 0.1 ms");
  assert.equal(durationText(0.42), `${tenths(0.4)} ms`);
  assert.equal(durationText(9.84), `${tenths(9.8)} ms`);
  // Rounding up to ten drops the tenth rather than showing "10.0".
  assert.equal(durationText(9.96), "10 ms");
  assert.equal(durationText(184.4), "184 ms");
  assert.equal(durationText(5023.4), `${whole(5023)} ms`);
  assert.equal(durationText(null), "");
  assert.equal(durationText(-1), "");
  assert.equal(durationText(NaN), "");
});

test("an entry's response time shows only once it has a response", () => {
  const times = { RequestedAt: "2026-12-17T10:00:00Z", RespondedAt: "2026-12-17T10:00:00.184Z" };
  assert.equal(entryTimeText({ ...times, StatusCode: 200 }), "184 ms");
  assert.equal(entryTimeText({ ...times, StatusCode: 0 }), "");
  assert.equal(entryTimeText({ ...times, StatusCode: -1 }), "");
  assert.equal(entryTimeText({ StatusCode: 200, RequestedAt: times.RequestedAt, RespondedAt: null }), "");
  assert.equal(entryTimeText(null), "");
});

const answeredAt = "2026-12-24T09:00:00.100Z";
const requestedAt = "2026-12-24T09:00:00Z";

test("an entry's status is its code, a dash once it was answered without one, and else still to come", () => {
  assert.equal(entryStatusText({ StatusCode: 404, RespondedAt: answeredAt }), "404");
  assert.equal(entryStatusText({ StatusCode: 0, RespondedAt: null }), "…");
  assert.equal(entryStatusText({ StatusCode: 0, RespondedAt: null }, { Status: "pending" }), "…");
  assert.equal(entryStatusText({ StatusCode: 0, RespondedAt: answeredAt, Metadata: { raw: true } }), "—", "a reply that isn't HTTP");
  assert.equal(entryStatusText({ StatusCode: -1, RespondedAt: null }, { Status: "completed" }), "—", "a launch that only wrote");
});

test("a reply without a status has its length and time all the same", () => {
  const reply = { Metadata: { raw: true }, StatusCode: 0, Length: "14", RequestedAt: requestedAt, RespondedAt: answeredAt };
  assert.equal(entryLengthText(reply), "14");
  assert.equal(entryTimeText(reply), "100 ms");
  assert.equal(entryLengthText({ ...reply, Length: "0", RespondedAt: null }), "");
});

test("a raw entry reads by its method, or as RAW when it has none", () => {
  assert.equal(entryMethodText({ Method: "POST", Metadata: { raw: true } }), "POST");
  assert.equal(entryMethodText({ Method: "", Metadata: { raw: true } }), "RAW");
  assert.equal(entryMethodText({ Method: "GET", Metadata: {} }), "GET");
  assert.equal(isRawEntry({ Metadata: { raw: true } }), true);
  assert.equal(isRawEntry({ Metadata: {} }), false);
  assert.equal(isRawEntry({}), false);
});

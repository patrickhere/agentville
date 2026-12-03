import assert from "node:assert/strict";
import { test } from "node:test";
import { ambientFocus, ambientOptions, isQuiet } from "../web/src/village/ambientMode.ts";

const DWELL = 20_000;
const agent = (id: string, status: "working" | "idle" | "waiting" | "done", startedAt = 0, kind: "main" | "subagent" = "main", sessionId = id) => ({ id, sessionId, status, startedAt, kind });

test("ambient mode is off unless asked for, and odd options fall back to the defaults", () => {
  assert.equal(ambientOptions(new URLSearchParams("")), null);
  assert.deepEqual(ambientOptions(new URLSearchParams("ambient")), { dwellMs: 20_000, quiet: [23, 7] });
  assert.deepEqual(ambientOptions(new URLSearchParams("ambient&dwell=45&quiet=22-6")), { dwellMs: 45_000, quiet: [22, 6] });
  assert.deepEqual(ambientOptions(new URLSearchParams("ambient&quiet=off")), { dwellMs: 20_000, quiet: null });
  assert.deepEqual(ambientOptions(new URLSearchParams("ambient&dwell=1&quiet=25-3")), { dwellMs: 20_000, quiet: [23, 7] });
  assert.deepEqual(ambientOptions(new URLSearchParams("ambient&dwell=abc&quiet=7-7")), { dwellMs: 20_000, quiet: [23, 7] });
});

test("quiet hours may run past midnight", () => {
  assert.equal(isQuiet(23, [23, 7]), true);
  assert.equal(isQuiet(3, [23, 7]), true);
  assert.equal(isQuiet(7, [23, 7]), false);
  assert.equal(isQuiet(12, [23, 7]), false);
  assert.equal(isQuiet(13, [12, 14]), true);
  assert.equal(isQuiet(14, [12, 14]), false);
  assert.equal(isQuiet(3, null), false);
});

test("whoever has waited longest gets the camera, and keeps it until answered", () => {
  const agents = [agent("a", "working"), agent("b", "waiting", 200), agent("c", "waiting", 100)];
  assert.equal(ambientFocus(agents, null, 0, 0, DWELL), "c");
  // Already watching one who waits: stay, however long it takes.
  assert.equal(ambientFocus(agents, "b", 0, 999_999, DWELL), "b");
  // Someone starts waiting while the camera is on a busy villager: go to them at once.
  assert.equal(ambientFocus(agents, "a", 0, 1, DWELL), "c");
});

test("busy villagers take turns, each for the dwell time", () => {
  const agents = [agent("b", "working"), agent("a", "working"), agent("z", "idle")];
  assert.equal(ambientFocus(agents, null, 0, 0, DWELL), "a");
  assert.equal(ambientFocus(agents, "a", 0, DWELL - 1, DWELL), "a");
  assert.equal(ambientFocus(agents, "a", 0, DWELL, DWELL), "b");
  assert.equal(ambientFocus(agents, "b", 0, DWELL, DWELL), "a");
  // The one watched stops working: on to someone who is.
  assert.equal(ambientFocus(agents, "z", 0, 1, DWELL), "a");
});

test("a waiting helper brings the camera to its villager; helpers are never followed themselves", () => {
  assert.equal(ambientFocus([agent("m:h", "waiting", 0, "subagent", "m"), agent("m", "working"), agent("n", "working")], null, 0, 0, DWELL), "m");
  assert.equal(ambientFocus([agent("x:h", "working", 0, "subagent", "x"), agent("m", "idle")], null, 0, 0, DWELL), null);
});

test("with nobody busy the camera shows the whole village", () => {
  assert.equal(ambientFocus([], "gone", 0, 0, DWELL), null);
});

import test from "node:test";
import assert from "node:assert/strict";
import { dueStates, isDue, newCardIntervals, statesFromLog, type LoggedReview } from "./srs";

const rev = (itemId: string, rating: LoggedReview["rating"], day: string): LoggedReview => ({
  itemId, rating, reviewedAt: `${day} 12:00:00`,
});
const NOW = new Date("2026-12-01T12:00:00Z");
const one = (...log: LoggedReview[]) => statesFromLog(log, NOW)[0];

test("a first 'easy' waits 2-3 weeks and 'forgot' returns tomorrow", () => {
  const i = newCardIntervals(NOW);
  assert.ok(i.easy >= 14 && i.easy <= 21, `easy=${i.easy}`);
  assert.equal(i.forgot, 1);
  assert.ok(i.hard > i.forgot && i.hard < i.easy);
});

test("remembering a card late earns a longer interval than on time", () => {
  const onTime = one(rev("a", "hard", "2026-06-01"), rev("a", "easy", "2026-06-03"));
  const late = one(rev("a", "hard", "2026-06-01"), rev("a", "easy", "2026-08-01"));
  assert.ok(late.interval > onTime.interval, `${late.interval} > ${onTime.interval}`);
});

test("forgetting resets the streak and returns the card tomorrow", () => {
  const s = one(rev("a", "easy", "2026-06-01"), rev("a", "easy", "2026-07-01"), rev("a", "forgot", "2026-11-30"));
  assert.equal(s.repetitions, 0);
  assert.equal(s.totalReviews, 3);
  assert.equal(s.correctReviews, 2);
  assert.ok(s.interval < s.nextIntervals.easy);
});

test("button previews match what the rating then schedules", () => {
  const before = one(rev("a", "easy", "2026-11-01"));
  for (const r of ["forgot", "hard", "easy"] as const) {
    const after = one(rev("a", "easy", "2026-11-01"), rev("a", r, "2026-12-01"));
    assert.equal(after.interval, before.nextIntervals[r], r);
  }
});

test("due cards come back most-likely-forgotten first; others are left out", () => {
  const states = statesFromLog([
    rev("solid", "easy", "2026-10-01"),
    rev("shaky", "forgot", "2026-10-01"),
    rev("fresh", "easy", "2026-11-30"),
  ], NOW);
  assert.deepEqual(dueStates(states, NOW).map((s) => s.itemId), ["shaky", "solid"]);
  assert.equal(isDue(states.find((s) => s.itemId === "fresh")!, NOW), false);
});

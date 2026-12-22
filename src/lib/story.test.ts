import test from "node:test";
import assert from "node:assert/strict";
import stories from "../../content/stories.json";
import { storyForWeek, storyWords } from "./story";

test("one story per week, changing on Monday and looping", () => {
  const id = (d: string) => storyForWeek(new Date(d)).id;
  assert.equal(id("2026-12-21T00:00:00Z"), "story-1");
  assert.equal(id("2026-12-27T23:59:59Z"), "story-1");
  assert.equal(id("2026-12-28T00:00:00Z"), "story-2");
  assert.equal(id("2027-02-15T00:00:00Z"), "story-1");
});

test("every story fits the card, has a full translation and marks its words cleanly", () => {
  for (const s of stories) {
    const words = s.dutch.flatMap(storyWords);
    assert.ok(words.length <= 140, `${s.id}: ${words.length} words`);
    assert.equal(s.dutch.length, s.english.length, s.id);
    assert.ok(words.some((w) => w.highlighted), s.id);
    for (const p of s.dutch) assert.equal((p.match(/\*/g) ?? []).length % 2, 0, s.id);
  }
});

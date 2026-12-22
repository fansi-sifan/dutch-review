import test from "node:test";
import assert from "node:assert/strict";
import { checkTyped, makeCloze } from "./cloze";

test("the blank plus the answer rebuilds the sentence, without punctuation in the answer", () => {
  for (const r of [0, 0.5, 0.99]) {
    const s = "De jongen heeft meer sap dan zijn moeder.";
    const c = makeCloze(s, () => r)!;
    assert.equal(c.before + c.answer + c.after, s);
    assert.match(c.answer, /^(jongen|heeft|meer|moeder)$/);
  }
});

test("names, repeated words and function words are never blanked", () => {
  assert.equal(makeCloze("Met Erik Smits."), null);
  assert.equal(makeCloze("Hij is in de tuin, een tuin."), null);
  assert.equal(makeCloze("Dit is het."), null);
});

test("accents, capitals and spacing don't matter", () => {
  assert.equal(checkTyped(" Een ", "één"), "correct");
  assert.equal(checkTyped("moeder", "Moeder"), "correct");
  assert.equal(checkTyped("oeder", "moeder"), "correct"); // first letter was shown
});

test("one-letter slips are close; anything further or short is wrong", () => {
  for (const t of ["moder", "moederr", "moedar", "meoder"]) {
    assert.notEqual(checkTyped(t, "moeder"), "wrong", t);
  }
  assert.equal(checkTyped("moder", "moeder"), "close");
  assert.equal(checkTyped("meoder", "moeder"), "close");
  assert.equal(checkTyped("vader", "moeder"), "wrong");
  assert.equal(checkTyped("vos", "vis"), "wrong");
  assert.equal(checkTyped("", "moeder"), "wrong");
});

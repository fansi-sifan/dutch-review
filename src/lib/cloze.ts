/** A sentence with one word removed, for the typing exercise. */
export interface Cloze {
  before: string;
  answer: string; // the word itself, without surrounding punctuation
  after: string;
}

export type TypedResult = "correct" | "close" | "wrong";

// Function words: too short or too ambiguous to be worth typing
const SKIP = new Set([
  "de", "het", "een", "en", "in", "op", "is", "zijn", "hij", "zij", "ik", "u", "deze", "dit", "die", "dat",
]);

/** Lowercase, straight apostrophes, no accents: phone keyboards make those hard, and they aren't the point. */
function normalize(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[’‘`]/g, "'")
    .toLowerCase()
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")
    .trim();
}

/** Blank out one content word, or null when no word is suitable. */
export function makeCloze(sentence: string, random: () => number = Math.random): Cloze | null {
  const words = [...sentence.matchAll(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)].map((m) => ({ w: m[0], at: m.index }));
  const counts = new Map<string, number>();
  for (const { w } of words) counts.set(normalize(w), (counts.get(normalize(w)) ?? 0) + 1);

  const candidates = words.filter(({ w, at }) => {
    const startsSentence = at === 0 || /[.!?]\s*$/.test(sentence.slice(0, at));
    const isName = !startsSentence && /^\p{Lu}/u.test(w);
    // A word that appears twice would give its own answer away
    return w.length > 3 && !SKIP.has(normalize(w)) && !isName && counts.get(normalize(w)) === 1;
  });
  if (!candidates.length) return null;

  const { w, at } = candidates[Math.floor(random() * candidates.length)];
  return { before: sentence.slice(0, at), answer: w, after: sentence.slice(at + w.length) };
}

/** True when a and b differ by one inserted, missing, changed or swapped letter. */
function oneEditApart(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const [ra, rb] = [a.slice(i), b.slice(i)];
  return (
    ra.slice(1) === rb.slice(1) || // changed
    ra === rb.slice(1) || // missing
    ra.slice(1) === rb || // extra
    (ra[0] === rb[1] && ra[1] === rb[0] && ra.slice(2) === rb.slice(2)) // swapped
  );
}

export function checkTyped(input: string, answer: string): TypedResult {
  const typed = normalize(input);
  const want = normalize(answer);
  if (!typed) return "wrong";
  // The first letter is shown as a hint, so also accept just the rest of the word
  if (typed === want || typed === want.slice(1)) return "correct";
  return want.length >= 5 && oneEditApart(typed, want) ? "close" : "wrong";
}

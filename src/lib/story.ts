import stories from "../../content/stories.json";

/**
 * A short serial for the fridge, one episode a week, built from words that were
 * being missed when it was written. Words between *asterisks* are highlighted.
 */
export interface Story {
  id: string;
  title: string;
  titleEnglish: string;
  dutch: string[]; // paragraphs, matched one to one by `english`
  english: string[];
}

export interface StoryWord {
  text: string;
  highlighted: boolean;
}

const FIRST_MONDAY = Date.UTC(2026, 11, 21);
const WEEK_MS = 7 * 86_400_000;

/** This week's episode. Changes on Mondays (UTC) and starts over after the last one. */
export function storyForWeek(now = new Date()): Story {
  const week = Math.floor((now.getTime() - FIRST_MONDAY) / WEEK_MS);
  return stories[((week % stories.length) + stories.length) % stories.length];
}

/** Split a paragraph into words, turning *word* into a highlight. */
export function storyWords(paragraph: string): StoryWord[] {
  return paragraph.split(/\s+/).map((w) => ({
    text: w.replace(/\*/g, ""),
    highlighted: w.includes("*"),
  }));
}

import { createEmptyCard, fsrs, Rating as Grade, type Card, type Grade as FsrsGrade } from "ts-fsrs";
import type { CardState, NextIntervals, Rating } from "@/types";

/**
 * Scheduling, as pure functions over a card's review history.
 *
 * FSRS replaces SM-2 because SM-2 ignores *when* a review happened: remembering
 * a 4-day card after 60 days earned the same next interval as remembering it on
 * time. FSRS credits the real gap, which is what matters with irregular use.
 *
 * State is always replayed from review_log rather than stored, so there is no
 * migration, and changing a setting here reschedules everything consistently.
 */

/** Chance of still remembering a card when it comes due. Lower = longer gaps. */
export const DESIRED_RETENTION = 0.85;

/** Above this many due cards, sessions stop introducing new course sentences. */
export const NEW_CARD_BACKLOG_LIMIT = 50;

const MAX_INTERVAL_DAYS = 365;

const scheduler = fsrs({
  request_retention: DESIRED_RETENTION,
  maximum_interval: MAX_INTERVAL_DAYS,
  enable_fuzz: false,
  enable_short_term: false, // day-granular: nothing is ever due again the same day
});

const GRADES: Record<Rating, FsrsGrade> = {
  forgot: Grade.Again,
  hard: Grade.Hard,
  easy: Grade.Easy,
};

export interface LoggedReview {
  itemId: string;
  rating: Rating;
  reviewedAt: string; // SQLite datetime('now'): "YYYY-MM-DD HH:MM:SS", UTC
}

interface Replay {
  card: Card;
  repetitions: number;
  total: number;
  correct: number;
}

function parseUtc(s: string): Date {
  return new Date(s.replace(" ", "T") + "Z");
}

function isoDay(d: Date): string {
  return d.toISOString().split("T")[0];
}

function replay(reviews: LoggedReview[]): Replay {
  let card = createEmptyCard(parseUtc(reviews[0].reviewedAt));
  let repetitions = 0;
  let correct = 0;
  for (const r of reviews) {
    card = scheduler.next(card, parseUtc(r.reviewedAt), GRADES[r.rating]).card;
    if (r.rating === "forgot") repetitions = 0;
    else {
      repetitions++;
      correct++;
    }
  }
  return { card, repetitions, total: reviews.length, correct };
}

function toState(itemId: string, r: Replay, now: Date): CardState {
  return {
    itemId,
    interval: r.card.scheduled_days,
    repetitions: r.repetitions,
    nextReview: isoDay(r.card.due),
    totalReviews: r.total,
    correctReviews: r.correct,
    retrievability: scheduler.get_retrievability(r.card, now, false),
    nextIntervals: previewIntervals(r.card, now),
  };
}

function previewIntervals(card: Card, now: Date): NextIntervals {
  const days = (g: FsrsGrade) => scheduler.next(card, now, g).card.scheduled_days;
  return { forgot: days(Grade.Again), hard: days(Grade.Hard), easy: days(Grade.Easy) };
}

/** What each button does to a card that has never been reviewed. */
export function newCardIntervals(now = new Date()): NextIntervals {
  return previewIntervals(createEmptyCard(now), now);
}

/** Current state of every reviewed card. `log` must be in chronological order. */
export function statesFromLog(log: LoggedReview[], now = new Date()): CardState[] {
  const byItem = new Map<string, LoggedReview[]>();
  for (const r of log) {
    const list = byItem.get(r.itemId);
    if (list) list.push(r);
    else byItem.set(r.itemId, [r]);
  }
  return [...byItem].map(([itemId, reviews]) => toState(itemId, replay(reviews), now));
}

export function isDue(state: CardState, now = new Date()): boolean {
  return state.nextReview <= isoDay(now);
}

/** Due cards, the ones most likely to be forgotten first. */
export function dueStates(states: CardState[], now = new Date()): CardState[] {
  return states
    .filter((s) => isDue(s, now))
    .sort((a, b) => a.retrievability - b.retrievability);
}

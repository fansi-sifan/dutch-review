import { NextRequest, NextResponse } from "next/server";
import {
  recordReview,
  getAllCardStates,
  getLastEasyItemIds,
  getEasyInModeItemIds,
  getCachedTranslations,
  getCustomCardsByIds,
  getNewCustomCards,
  type CustomCard,
} from "@/lib/db";
import { getItemsByIds, getNewItems, getItemsForUnits } from "@/lib/content";
import { dueStates, newCardIntervals, NEW_CARD_BACKLOG_LIMIT } from "@/lib/srs";
import { makeCloze } from "@/lib/cloze";
import type { CardState, ReviewCard, ReviewResult } from "@/types";

/** Fisher-Yates in-place shuffle */
function shuffle<T>(arr: T[]): void {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}

function customToReviewCard(card: CustomCard, state: ReviewCard["state"]): ReviewCard {
  return {
    itemId: card.id,
    unitId: "custom",
    unitName: "My Vocabulary",
    lessonId: "custom",
    lessonType: "Custom",
    sentences: [card.dutch],
    audioFolder: "",
    lessonAudio: {},
    state,
    translation: card.english ?? undefined,
  };
}

/** Drop cards already used, by id or by identical Dutch text. Marks the survivors as used. */
function takeUnused<T extends ReviewCard>(cards: T[], usedIds: Set<string>, usedDutch: Set<string>): T[] {
  return cards.filter((c) => {
    const dutch = (c.sentences[0] ?? "").trim();
    if (usedIds.has(c.itemId) || usedDutch.has(dutch)) return false;
    usedIds.add(c.itemId);
    usedDutch.add(dutch);
    return true;
  });
}

/** Look up cards by id, keeping the order of `ids` (the underlying lookups lose it). */
async function resolveCards(ids: string[], stateMap: Record<string, CardState>): Promise<ReviewCard[]> {
  const custom = await getCustomCardsByIds(ids.filter((id) => id.startsWith("custom-")));
  const byId = new Map<string, ReviewCard>([
    ...getItemsByIds(ids).map((c) => [c.itemId, { ...c, state: stateMap[c.itemId] ?? null }] as const),
    ...custom.map((c) => [c.id, customToReviewCard(c, stateMap[c.id] ?? null)] as const),
  ]);
  return ids.flatMap((id) => byId.get(id) ?? []);
}

/** The card as a typing exercise, or nothing if no word in it suits a blank. */
function asTypingCard(card: ReviewCard): ReviewCard[] {
  const cloze = makeCloze(card.sentences[0] ?? "");
  return cloze ? [{ ...card, cloze, reviewMode: "type" }] : [];
}

// GET /api/reviews?units=1,2,3,4,5,6[&mode=reverse][&audio=0][&typing=0][&exclude=id,id]
//   audio=0  — sound is off, so don't hand out listening cards
//   typing=0 — typing exercise is switched off
//   exclude  — cards already shown this session; without it they hold on to the
//              due slots and later batches fill up with new cards instead
export async function GET(req: NextRequest) {
  const url = req.nextUrl;
  const unitsParam = url.searchParams.get("units") ?? "1,2,3,4,5";
  const mode = url.searchParams.get("mode") ?? "forward";
  const unlockedUnits = unitsParam.split(",").map(Number).filter(Boolean);
  const audioOn = url.searchParams.get("audio") !== "0";
  const typingOn = url.searchParams.get("typing") !== "0";
  const excludeIds = (url.searchParams.get("exclude") ?? "").split(",").filter(Boolean);
  const sessionSize = 20;

  const allStates = await getAllCardStates();
  const stateMap = Object.fromEntries(allStates.map((s) => [s.itemId, s]));
  const seenIds = new Set(allStates.map((s) => s.itemId));

  let cards: ReviewCard[];

  if (mode === "type") {
    // Typing practice: 20 cards last rated "easy", shakiest first
    const inUnits = new Set(getItemsForUnits(unlockedUnits).map((c) => c.itemId));
    const easyIds = new Set(await getLastEasyItemIds([...seenIds]));
    const states = allStates
      .filter((s) => easyIds.has(s.itemId) && (inUnits.has(s.itemId) || s.itemId.startsWith("custom-")))
      .sort((a, b) => a.retrievability - b.retrievability);
    const resolved = await resolveCards(states.map((s) => s.itemId), stateMap);
    cards = takeUnused(resolved, new Set(), new Set()).flatMap(asTypingCard).slice(0, sessionSize);
    shuffle(cards);
  } else if (mode === "audio" || mode === "reverse") {
    const allItems = getItemsForUnits(unlockedUnits);
    const allEligibleIds = [...allItems.map((i) => i.itemId), ...Array.from(seenIds).filter(id => id.startsWith("custom-"))];

    // Audio drill: cards whose last review was "easy" (same as before)
    // Reverse drill: cards that have been rated easy in audio mode at least once
    const eligibleIds = mode === "audio"
      ? await getLastEasyItemIds(allEligibleIds)
      : await getEasyInModeItemIds(allEligibleIds, "audio");

    if (!eligibleIds.length) return NextResponse.json({ cards: [], total: 0 });

    const customIds = eligibleIds.filter((id) => id.startsWith("custom-"));
    const contentIds = eligibleIds.filter((id) => !id.startsWith("custom-"));

    const contentCards = getItemsByIds(contentIds);
    const customRaw = await getCustomCardsByIds(customIds);
    const customCards = customRaw.map(c => customToReviewCard(c, stateMap[c.id] ?? null));

    const reviewMode = mode === "audio" ? "audio" as const : "reverse" as const;
    const combined = [
      ...contentCards.map(c => ({ ...c, state: stateMap[c.itemId] ?? null, reviewMode })),
      ...customCards.map(c => ({ ...c, reviewMode })),
    ];
    shuffle(combined);
    cards = combined;
  } else {
    // Blended session: 12 due (mixed forward/audio/reverse) + 8 new.
    // With a backlog, all 20 are due and new course sentences wait.
    const due = dueStates(allStates);
    const newCardSlots = due.length > NEW_CARD_BACKLOG_LIMIT ? 0 : 8;
    const maxDue = sessionSize - newCardSlots;
    const audioSlots = audioOn ? 4 : 0;
    const reverseSlots = 4;

    const excludedCustom = await getCustomCardsByIds(excludeIds.filter((id) => id.startsWith("custom-")));
    const usedIds = new Set(excludeIds);
    const usedDutch = new Set([
      ...getItemsByIds(excludeIds).map((c) => (c.sentences[0] ?? "").trim()),
      ...excludedCustom.map((c) => c.dutch.trim()),
    ]);

    const dueInOrder = takeUnused(await resolveCards(due.map((s) => s.itemId), stateMap), usedIds, usedDutch);

    // Typing cards get reserved slots: they are cards you know, so the
    // most-forgotten-first order would otherwise never reach them.
    const typingSlots = typingOn ? 4 : 0;
    const typeable = new Set(typingSlots ? await getLastEasyItemIds(dueInOrder.map((c) => c.itemId)) : []);
    const typingCards = dueInOrder.filter((c) => typeable.has(c.itemId)).flatMap(asTypingCard).slice(0, typingSlots);
    const typingIds = new Set(typingCards.map((c) => c.itemId));
    const dueCards = dueInOrder.filter((c) => !typingIds.has(c.itemId)).slice(0, maxDue - typingCards.length);
    const dueIds = dueCards.map((c) => c.itemId);

    // Audio-eligible: last review was "easy" (learned in forward)
    // Reverse-eligible: ever rated "easy" in audio mode
    const [audioEligibleIds, reverseEligibleIds] = await Promise.all([
      getLastEasyItemIds(dueIds),
      getEasyInModeItemIds(dueIds, "audio"),
    ]);

    // Pick reverse cards first (highest tier), then audio, rest stay forward
    const reverseSet = new Set(
      reverseEligibleIds
        .sort(() => Math.random() - 0.5)
        .slice(0, reverseSlots)
    );
    const audioEligibleNotReverse = audioEligibleIds.filter((id) => !reverseSet.has(id));
    const audioSet = new Set(
      audioEligibleNotReverse
        .sort(() => Math.random() - 0.5)
        .slice(0, audioSlots)
    );

    const taggedDue = dueCards.map((c) => ({
      ...c,
      reviewMode: reverseSet.has(c.itemId)
        ? "reverse" as const
        : audioSet.has(c.itemId)
        ? "audio" as const
        : "forward" as const,
    }));

    // New cards: always forward. Words you added yourself still come through
    // during a backlog; only new course sentences are paused.
    const newSlots = Math.max(8, sessionSize - taggedDue.length - typingCards.length);
    const newCustomCards = takeUnused(
      (await getNewCustomCards(seenIds)).map((c) => customToReviewCard(c, null)), usedIds, usedDutch
    ).slice(0, newSlots).map((c) => ({ ...c, reviewMode: "forward" as const }));
    const newContentCards = newCardSlots === 0 ? [] : takeUnused(
      getNewItems(unlockedUnits, seenIds, Infinity), usedIds, usedDutch
    ).slice(0, newSlots - newCustomCards.length).map((c) => ({ ...c, reviewMode: "forward" as const }));

    const allCards = [...taggedDue, ...typingCards, ...newCustomCards, ...newContentCards];
    shuffle(allCards);
    cards = allCards;
  }

  // Attach cached translations (skip custom cards that already have english)
  const idsNeedingTranslation = cards.filter(c => !c.translation).map(c => c.itemId);
  const translationMap = await getCachedTranslations(idsNeedingTranslation);
  const firstIntervals = newCardIntervals();
  const cardsWithTranslations = cards.map((c) => ({
    ...c,
    nextIntervals: c.state?.nextIntervals ?? firstIntervals,
    translation: c.translation ?? translationMap[c.itemId] ?? undefined,
  }));

  return NextResponse.json({ cards: cardsWithTranslations, total: cardsWithTranslations.length });
}

// POST /api/reviews  body: ReviewResult[]
export async function POST(req: NextRequest) {
  const results: ReviewResult[] = await req.json();
  const updated = await Promise.all(
    results.map((r) => recordReview(r.itemId, r.rating, r.responseTimeMs, r.mode ?? "forward"))
  );
  return NextResponse.json({ updated });
}

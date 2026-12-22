import { NextRequest, NextResponse } from "next/server";
import { getAllCardStates, getLastEasyItemIds, getEasyInModeItemIds } from "@/lib/db";
import { getItemsForUnits } from "@/lib/content";
import { dueStates, NEW_CARD_BACKLOG_LIMIT } from "@/lib/srs";

// GET /api/counts?units=1,2,3,4,5,6
export async function GET(req: NextRequest) {
  const unitsParam = req.nextUrl.searchParams.get("units") ?? "1,2,3,4,5,6";
  const unlockedUnits = unitsParam.split(",").map(Number).filter(Boolean);

  const [allStates, contentItems] = await Promise.all([
    getAllCardStates(),
    Promise.resolve(getItemsForUnits(unlockedUnits)),
  ]);

  const allIds = allStates.map((s) => s.itemId);
  // Audio-ready = last review was "easy"
  // Reverse-ready = ever rated "easy" in audio mode
  const [audioReadyIds, reverseReadyIds] = await Promise.all([
    getLastEasyItemIds(allIds),
    getEasyInModeItemIds(allIds, "audio"),
  ]);

  const due = dueStates(allStates).length;

  const contentById = new Set(contentItems.map((c) => c.itemId));
  const typingReady = audioReadyIds.filter((id) => contentById.has(id) || id.startsWith("custom-")).length;

  return NextResponse.json({
    typingReady,
    due,
    newCardsPaused: due > NEW_CARD_BACKLOG_LIMIT,
    studied: allStates.length,
    audioReady: audioReadyIds.length,
    reverseReady: reverseReadyIds.length,
    total: contentItems.length,
  });
}

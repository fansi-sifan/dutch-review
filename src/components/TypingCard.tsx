"use client";

import { useState } from "react";
import type { Cloze, TypedResult } from "@/lib/cloze";

interface Props {
  cloze: Cloze;
  translation: string | null;
  result: TypedResult | null; // null until submitted
  onSubmit: (input: string) => void;
}

const RESULT = {
  correct: { text: "Correct", color: "text-green-700" },
  close: { text: "Almost, check the spelling", color: "text-amber-700" },
  wrong: { text: "Not quite", color: "text-red-700" },
};

export default function TypingCard({ cloze, translation, result, onSubmit }: Props) {
  const [input, setInput] = useState("");
  const { before, answer, after } = cloze;

  return (
    <div className="w-full space-y-5 text-center">
      <p className="text-base text-stone-500 italic">{translation ?? "translating…"}</p>

      <p lang="nl" className="text-2xl font-medium text-stone-800 leading-relaxed">
        {before}
        {result ? (
          <span className={`font-bold ${RESULT[result].color}`}>{answer}</span>
        ) : (
          <span className="text-teal-600 whitespace-nowrap" aria-label={`missing word, starts with ${answer[0]}, ${answer.length} letters`}>
            {answer[0]}
            <span className="tracking-widest">{"_".repeat(answer.length - 1)}</span>
          </span>
        )}
        {after}
      </p>

      {result ? (
        <p role="status" className={`text-sm ${RESULT[result].color}`}>
          {RESULT[result].text}
          {result !== "correct" && input.trim() && <span className="text-stone-500"> · you typed “{input.trim()}”</span>}
        </p>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); onSubmit(input); }} className="space-y-3">
          <input
            autoFocus
            lang="nl"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            aria-label="Missing Dutch word"
            placeholder="Type the missing word"
            autoCapitalize="none"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            className="w-full px-4 py-3 rounded-xl border border-stone-300 bg-white text-lg text-center text-stone-800 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-teal-400"
          />
          <button type="submit" className="w-full py-4 rounded-2xl bg-teal-600 text-white font-medium text-lg active:scale-[0.98] transition-transform">
            {input.trim() ? "Check" : "I don't know"}
          </button>
        </form>
      )}
    </div>
  );
}

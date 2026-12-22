import Link from "next/link";
import { storyForWeek, storyWords } from "@/lib/story";

export const dynamic = "force-dynamic"; // the episode depends on today's date

export default function StoryPage() {
  const story = storyForWeek();
  return (
    <main className="min-h-screen bg-stone-50 max-w-2xl mx-auto px-5 py-8 space-y-6">
      <Link href="/" className="text-sm text-stone-400 hover:text-stone-600">← Back</Link>
      <div>
        <p className="text-xs text-stone-500 uppercase tracking-wide font-medium">Story of the week</p>
        <h1 lang="nl" className="text-2xl font-bold text-stone-800 mt-1">{story.title}</h1>
      </div>
      <p className="text-sm text-stone-500">Read it in Dutch first. Tap a paragraph for the English.</p>
      {story.dutch.map((paragraph, i) => (
        <details key={i} className="bg-white rounded-2xl border border-stone-200 p-5">
          <summary lang="nl" className="list-none [&::-webkit-details-marker]:hidden cursor-pointer text-lg leading-relaxed text-stone-800">
            {storyWords(paragraph).map((w, j) => (
              <span key={j}>{w.highlighted ? <mark className="bg-yellow-200 rounded px-0.5">{w.text}</mark> : w.text} </span>
            ))}
          </summary>
          <p className="mt-3 pt-3 border-t border-stone-100 text-stone-500">{story.english[i]}</p>
        </details>
      ))}
    </main>
  );
}

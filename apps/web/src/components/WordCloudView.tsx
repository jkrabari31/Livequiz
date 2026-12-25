import { Cloud } from "lucide-react";
import type { WordCountEntry } from "@panquiz/shared";

const WORD_COLORS = [
  "text-indigo-600",
  "text-teal-600",
  "text-rose-500",
  "text-sky-600",
  "text-violet-600",
  "text-amber-600",
  "text-emerald-600",
  "text-fuchsia-600",
];

interface WordCloudViewProps {
  words: WordCountEntry[];
  totalResponses: number;
}

export function WordCloudView({ words, totalResponses }: WordCloudViewProps) {
  if (words.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-3xl border-2 border-dashed border-teal-200 bg-white/80 px-6 py-16 text-center backdrop-blur-sm">
        <div className="animate-float-slow mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-50 text-teal-600">
          <Cloud className="h-7 w-7" />
        </div>
        <p className="text-base font-bold text-slate-800">Waiting for words...</p>
        <p className="mt-1 text-sm text-slate-500">
          Words will appear here live — popular words grow bigger!
        </p>
      </div>
    );
  }

  const maxCount = Math.max(...words.map((w) => w.count), 1);
  const minCount = Math.min(...words.map((w) => w.count), 1);
  const span = Math.max(1, maxCount - minCount);

  return (
    <div className="rounded-3xl border border-white/90 bg-white/90 px-6 py-10 shadow-xl shadow-teal-100/50 backdrop-blur-md sm:px-10 sm:py-12">
      <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-3 sm:gap-x-7 sm:gap-y-4">
        {words.map((entry, idx) => {
          const ratio = maxCount === minCount ? (idx === 0 ? 1 : 0.45) : (entry.count - minCount) / span;
          const fontSizePx = Math.round(18 + ratio * 44);
          const color = WORD_COLORS[idx % WORD_COLORS.length];
          const fontWeight = ratio > 0.65 ? 900 : ratio > 0.35 ? 800 : 700;

          return (
            <span
              key={entry.word}
              title={`${entry.word}: ${entry.count}`}
              className={`animate-pop-in inline-flex items-baseline gap-1 leading-none tracking-tight transition-all duration-500 ${color}`}
              style={{
                fontSize: `${fontSizePx}px`,
                fontWeight,
              }}
            >
              <span className="capitalize">{entry.word}</span>
              {entry.count > 1 && (
                <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[11px] font-bold text-slate-500 align-top">
                  {entry.count}
                </span>
              )}
            </span>
          );
        })}
      </div>

      <div className="mt-8 text-center text-xs font-semibold text-slate-400">
        {totalResponses} {totalResponses === 1 ? "submission" : "submissions"} • {words.length}{" "}
        {words.length === 1 ? "unique word" : "unique words"}
      </div>
    </div>
  );
}

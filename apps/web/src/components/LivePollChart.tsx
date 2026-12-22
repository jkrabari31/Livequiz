import { useEffect, useRef, useState } from "react";
import { Crown } from "lucide-react";
import { OPTION_STYLES } from "../lib/constants";
import { quizAudio } from "../lib/audio";

interface VotePop {
  id: string;
  optionIndex: number;
  delta: number;
}

interface LivePollChartProps {
  options: string[];
  counts: number[];
  totalVotes: number;
  /** True when the poll has ended (highlights final winner(s)). */
  isFinal?: boolean;
  /** Play subtle vote pop sound when new votes arrive. */
  enableSound?: boolean;
}

export function LivePollChart({
  options,
  counts,
  totalVotes,
  isFinal = false,
  enableSound = true,
}: LivePollChartProps) {
  const prevCountsRef = useRef<number[]>(counts);
  const [pops, setPops] = useState<VotePop[]>([]);

  useEffect(() => {
    const prev = prevCountsRef.current;
    const newPops: VotePop[] = [];

    options.forEach((_, idx) => {
      const currVal = counts[idx] ?? 0;
      const prevVal = prev[idx] ?? 0;
      const delta = currVal - prevVal;
      if (delta > 0) {
        newPops.push({
          id: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
          optionIndex: idx,
          delta,
        });
      }
    });

    prevCountsRef.current = counts;

    if (newPops.length > 0) {
      if (enableSound && !isFinal) {
        quizAudio.playVotePop();
      }
      setPops((current) => [...current.slice(-16), ...newPops]);
      const ids = new Set(newPops.map((p) => p.id));
      window.setTimeout(() => {
        setPops((current) => current.filter((p) => !ids.has(p.id)));
      }, 1050);
    }
  }, [counts, options, enableSound, isFinal]);

  const maxVotes = Math.max(0, ...counts);

  return (
    <div className="rounded-3xl border border-slate-200 bg-white px-4 pb-6 pt-10 shadow-sm sm:px-8 sm:pt-12">
      <div
        className={`grid items-end gap-3 sm:gap-6 ${
          options.length === 2
            ? "grid-cols-2"
            : options.length === 3
              ? "grid-cols-3"
              : "grid-cols-2 sm:grid-cols-4"
        }`}
      >
        {options.map((opt, idx) => {
          const style = OPTION_STYLES[idx] ?? OPTION_STYLES[0];
          const count = counts[idx] ?? 0;
          const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
          const isLeader = maxVotes > 0 && count === maxVotes;
          // Relative bar height so the leading bar fills the visual stage smoothly
          const barHeightPct =
            maxVotes > 0 ? Math.max(8, Math.round((count / maxVotes) * 100)) : 4;
          const colPops = pops.filter((p) => p.optionIndex === idx);

          return (
            <div key={idx} className="flex flex-col items-center">
              {/* Bar Stage */}
              <div className="relative flex h-52 w-full flex-col items-center justify-end sm:h-64">
                {/* Floating +1 / +N vote bubbles */}
                {colPops.map((pop) => (
                  <span
                    key={pop.id}
                    className="animate-vote-pop pointer-events-none absolute left-1/2 z-20 rounded-full bg-slate-900 px-2.5 py-0.5 text-xs font-black text-white shadow-md"
                    style={{ bottom: `calc(${barHeightPct}% + 42px)` }}
                  >
                    +{pop.delta}
                  </span>
                ))}

                {/* Percentage, Count & Leader Crown */}
                <div className="mb-2 flex flex-col items-center transition-all duration-300">
                  {isLeader && (
                    <Crown
                      className={`mb-1 h-6 w-6 fill-amber-400 text-amber-500 drop-shadow-xs transition-all sm:h-7 sm:w-7 ${
                        isFinal ? "animate-crown-bounce" : ""
                      }`}
                    />
                  )}
                  <span
                    className={`text-2xl font-black tabular-nums sm:text-3xl ${
                      isLeader ? "text-slate-900" : "text-slate-700"
                    }`}
                  >
                    {pct}%
                  </span>
                  <span className="text-xs font-bold text-slate-500 tabular-nums">
                    {count} {count === 1 ? "vote" : "votes"}
                  </span>
                </div>

                {/* Animated Rising Column */}
                <div
                  className={`w-full max-w-[120px] rounded-t-2xl transition-all duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)] ${
                    isLeader
                      ? `${isFinal ? "bg-teal-500" : style.bar} shadow-lg ring-4 ${
                          isFinal ? "ring-teal-200" : "ring-amber-200/80"
                        }`
                      : style.bar
                  }`}
                  style={{ height: `${barHeightPct}%`, opacity: isLeader || totalVotes === 0 ? 1 : 0.82 }}
                />
              </div>

              {/* Base Line + Option Label */}
              <div className="mt-0 w-full border-t-2 border-slate-200 pt-3 text-center">
                <div className="inline-flex items-center gap-1.5">
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-xs font-black ${style.bg}`}
                  >
                    {style.label}
                  </span>
                  {isFinal && isLeader && (
                    <span className="rounded-full bg-teal-600 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                      Winner
                    </span>
                  )}
                </div>
                <p className="mt-1.5 line-clamp-2 text-sm font-bold leading-snug text-slate-900 sm:text-base">
                  {opt}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

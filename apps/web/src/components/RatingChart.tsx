import { Star } from "lucide-react";

interface RatingChartProps {
  scaleMax: 5 | 10;
  counts: number[];
  totalVotes: number;
}

export function RatingChart({ scaleMax, counts, totalVotes }: RatingChartProps) {
  let sum = 0;
  let maxCount = 0;
  for (let i = 0; i < scaleMax; i++) {
    const c = counts[i] ?? 0;
    sum += c * (i + 1);
    if (c > maxCount) maxCount = c;
  }
  const average = totalVotes > 0 ? Math.round((sum / totalVotes) * 10) / 10 : 0;
  const fillPct = (average / scaleMax) * 100;

  return (
    <div className="space-y-5 rounded-3xl border border-white/90 bg-white/90 p-6 shadow-xl shadow-amber-100/50 backdrop-blur-md sm:p-8">
      {/* Big Animated Average Score */}
      <div className="flex flex-col items-center justify-center text-center">
        <div className="inline-flex items-center gap-2 rounded-full bg-amber-50 px-3.5 py-1 text-xs font-bold uppercase tracking-wider text-amber-700 ring-1 ring-amber-200/80">
          <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />
          Average Rating
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <span className="text-5xl font-black tabular-nums text-slate-900 sm:text-6xl">
            {totalVotes > 0 ? average.toFixed(1) : "—"}
          </span>
          <span className="text-2xl font-bold text-slate-400">/ {scaleMax}</span>
        </div>

        <div className="mt-3 h-3 w-full max-w-sm overflow-hidden rounded-full bg-slate-200">
          <div
            className="h-full rounded-full bg-gradient-to-r from-amber-400 via-orange-400 to-teal-500 transition-all duration-700 ease-out"
            style={{ width: `${fillPct}%` }}
          />
        </div>
        <div className="mt-2 text-xs font-semibold text-slate-500">
          {totalVotes} {totalVotes === 1 ? "rating" : "ratings"}
        </div>
      </div>

      {/* Distribution Columns */}
      <div
        className={`grid items-end gap-2 pt-4 ${
          scaleMax === 5 ? "grid-cols-5 sm:gap-4" : "grid-cols-5 sm:grid-cols-10 sm:gap-2"
        }`}
      >
        {Array.from({ length: scaleMax }, (_, idx) => {
          const count = counts[idx] ?? 0;
          const barPct = maxCount > 0 ? Math.max(8, Math.round((count / maxCount) * 100)) : 4;
          const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
          return (
            <div key={idx} className="flex flex-col items-center">
              <div className="flex h-36 w-full flex-col items-center justify-end sm:h-40">
                <span className="mb-1 text-xs font-extrabold tabular-nums text-slate-700">
                  {count}
                </span>
                <div
                  className="w-full max-w-[64px] rounded-t-xl bg-gradient-to-t from-teal-500 to-cyan-400 shadow-xs transition-all duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)]"
                  style={{ height: `${barPct}%`, opacity: count > 0 ? 1 : 0.25 }}
                />
              </div>
              <div className="mt-0 w-full border-t-2 border-slate-200 pt-2 text-center">
                <div className="text-sm font-black text-slate-900">{idx + 1}</div>
                <div className="text-[10px] font-semibold text-slate-400">{pct}%</div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

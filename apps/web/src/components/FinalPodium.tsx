import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { Crown, Download, Home, RotateCcw, FastForward } from "lucide-react";
import type { LeaderboardEntry } from "@panquiz/shared";
import { quizAudio } from "../lib/audio";

interface FinalPodiumProps {
  quizTitle: string;
  standings: LeaderboardEntry[];
  onExportCsv: () => void;
  onGoHome: () => void;
}

const CONFETTI_COLORS = [
  "#f59e0b",
  "#4f46e5",
  "#10b981",
  "#f43f5e",
  "#0ea5e9",
  "#eab308",
  "#8b5cf6",
];

function ConfettiBurst({ seed }: { seed: number }) {
  const pieces = useMemo(() => {
    return Array.from({ length: 42 }, (_, i) => {
      const n = (i * 9301 + seed * 49297 + 233280) % 233280;
      const r1 = n / 233280;
      const r2 = ((n * 7 + 13) % 233280) / 233280;
      const r3 = ((n * 19 + 41) % 233280) / 233280;
      return {
        id: i,
        left: `${Math.round(r1 * 96) + 2}%`,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        delay: `${(r2 * 0.9).toFixed(2)}s`,
        duration: `${(2.6 + r3 * 1.4).toFixed(2)}s`,
        size: r1 > 0.5 ? "h-3 w-2" : "h-2.5 w-2.5 rounded-full",
      };
    });
  }, [seed]);

  return (
    <div className="pointer-events-none fixed inset-0 z-30 overflow-hidden" aria-hidden="true">
      {pieces.map((p) => (
        <span
          key={p.id}
          className={`animate-confetti-fall absolute top-0 ${p.size}`}
          style={
            {
              left: p.left,
              backgroundColor: p.color,
              "--delay": p.delay,
              "--duration": p.duration,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}

/**
 * Reveal steps:
 * 0 = Suspense intro ("And the winners are...") + drumroll
 * 1 = 3rd place revealed
 * 2 = 2nd place revealed
 * 3 = 1st place revealed + confetti + victory fanfare
 * 4 = Full standings list shown below
 */
export function FinalPodium({ quizTitle, standings, onExportCsv, onGoHome }: FinalPodiumProps) {
  const [step, setStep] = useState<number>(standings.length === 0 ? 4 : 0);
  const [runSeed, setRunSeed] = useState(1);

  const first = standings[0] ?? null;
  const second = standings[1] ?? null;
  const third = standings[2] ?? null;

  useEffect(() => {
    if (standings.length === 0) {
      setStep(4);
      return;
    }

    const timers: number[] = [];
    setStep(0);

    // Drumroll builds suspense right before the first winner appears
    quizAudio.playDrumroll(1700);

    let elapsed = 0;

    if (third) {
      elapsed += 1900;
      timers.push(
        window.setTimeout(() => {
          setStep(1);
          quizAudio.playPodiumReveal(3);
        }, elapsed)
      );
      elapsed += 2300;
    } else {
      elapsed += 1900;
    }

    if (second) {
      timers.push(
        window.setTimeout(() => {
          setStep(2);
          quizAudio.playPodiumReveal(2);
        }, elapsed)
      );
      elapsed += 2500;
    }

    if (first) {
      timers.push(
        window.setTimeout(() => {
          setStep(3);
          quizAudio.playPodiumReveal(1);
        }, elapsed)
      );
      elapsed += 1400;
    }

    timers.push(
      window.setTimeout(() => {
        setStep(4);
      }, elapsed)
    );

    return () => {
      for (const id of timers) window.clearTimeout(id);
    };
  }, [runSeed, standings.length, first, second, third]);

  const handleReplay = () => {
    quizAudio.unlock();
    setRunSeed((s) => s + 1);
  };

  const handleSkip = () => {
    setStep(4);
  };

  const showThird = Boolean(third && step >= 1);
  const showSecond = Boolean(second && step >= 2);
  const showFirst = Boolean(first && step >= 3);
  const showStandings = step >= 4;

  const statusText =
    step === 0
      ? "And the winners are..."
      : step === 1
        ? "3rd Place!"
        : step === 2
          ? "2nd Place!"
          : step === 3
            ? "Champion!"
            : "Final Results";

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-8">
      {showFirst && <ConfettiBurst key={runSeed} seed={runSeed} />}

      {/* Header + Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-xs font-bold uppercase tracking-widest text-amber-600">
            {statusText}
          </div>
          <h2 className="text-3xl font-extrabold text-slate-900">{quizTitle}</h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!showStandings && standings.length > 0 && (
            <button
              onClick={handleSkip}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              <FastForward className="h-4 w-4" />
              Skip
            </button>
          )}
          {showStandings && standings.length > 0 && (
            <button
              onClick={handleReplay}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RotateCcw className="h-4 w-4" />
              Replay
            </button>
          )}
          <button
            onClick={onExportCsv}
            className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-800 hover:bg-slate-50"
          >
            <Download className="h-4 w-4" />
            Export CSV
          </button>
          <button
            onClick={onGoHome}
            className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-indigo-700"
          >
            <Home className="h-4 w-4" />
            Home
          </button>
        </div>
      </div>

      {/* Animated Podium Stage */}
      {standings.length > 0 && (
        <div className="rounded-3xl border border-slate-200 bg-white px-4 pb-0 pt-10 shadow-sm sm:px-8">
          <div className="grid min-h-[290px] grid-cols-3 items-end gap-3 sm:min-h-[330px] sm:gap-6">
            {/* 2nd Place (Left) */}
            <div className="flex flex-col items-center justify-end">
              {showSecond && second ? (
                <div key={`2-${runSeed}`} className="animate-podium-rise flex w-full flex-col items-center">
                  <div className="mb-1.5 max-w-full truncate text-center text-sm font-extrabold text-slate-900 sm:text-lg">
                    {second.name}
                  </div>
                  <div className="mb-2.5 text-xs font-bold text-slate-500 sm:text-sm">
                    {second.score.toLocaleString()} pts
                  </div>
                  <div className="flex h-36 w-full flex-col items-center justify-center rounded-t-3xl bg-gradient-to-b from-slate-200 to-slate-400 text-slate-900 shadow-md sm:h-44">
                    <span className="text-4xl font-black sm:text-5xl">2</span>
                    <span className="mt-1 text-[11px] font-bold uppercase tracking-wider text-slate-700">
                      {second.correctCount} correct
                    </span>
                  </div>
                </div>
              ) : (
                <div className="h-36 w-full sm:h-44" />
              )}
            </div>

            {/* 1st Place (Center) */}
            <div className="flex flex-col items-center justify-end">
              {showFirst && first ? (
                <div key={`1-${runSeed}`} className="animate-podium-rise flex w-full flex-col items-center">
                  <Crown className="animate-crown-bounce mb-1 h-9 w-9 fill-amber-400 text-amber-500 drop-shadow-sm sm:h-11 sm:w-11" />
                  <div className="mb-1.5 max-w-full truncate text-center text-base font-black text-slate-900 sm:text-2xl">
                    {first.name}
                  </div>
                  <div className="mb-2.5 rounded-full bg-amber-100 px-3 py-0.5 text-xs font-extrabold text-amber-800 sm:text-sm">
                    {first.score.toLocaleString()} pts
                  </div>
                  <div className="flex h-48 w-full flex-col items-center justify-center rounded-t-3xl bg-gradient-to-b from-amber-300 via-amber-400 to-amber-500 text-slate-900 shadow-lg ring-4 ring-amber-200/70 sm:h-56">
                    <span className="text-5xl font-black sm:text-6xl">1</span>
                    <span className="mt-1 text-xs font-bold uppercase tracking-wider text-amber-950/80">
                      {first.correctCount} correct
                    </span>
                  </div>
                </div>
              ) : step === 0 ? (
                <div className="mb-16 text-center">
                  <div className="animate-pulse text-lg font-extrabold text-slate-400 sm:text-xl">
                    Calculating winners...
                  </div>
                </div>
              ) : (
                <div className="h-48 w-full sm:h-56" />
              )}
            </div>

            {/* 3rd Place (Right) */}
            <div className="flex flex-col items-center justify-end">
              {showThird && third ? (
                <div key={`3-${runSeed}`} className="animate-podium-rise flex w-full flex-col items-center">
                  <div className="mb-1.5 max-w-full truncate text-center text-sm font-extrabold text-slate-900 sm:text-lg">
                    {third.name}
                  </div>
                  <div className="mb-2.5 text-xs font-bold text-slate-500 sm:text-sm">
                    {third.score.toLocaleString()} pts
                  </div>
                  <div className="flex h-28 w-full flex-col items-center justify-center rounded-t-3xl bg-gradient-to-b from-orange-300 to-orange-500 text-white shadow-md sm:h-32">
                    <span className="text-4xl font-black sm:text-5xl">3</span>
                    <span className="mt-1 text-[11px] font-bold uppercase tracking-wider text-orange-50">
                      {third.correctCount} correct
                    </span>
                  </div>
                </div>
              ) : (
                <div className="h-28 w-full sm:h-32" />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Full Standings (fades in after podium reveal) */}
      {showStandings && (
        <div className="animate-pop-in">
          <h3 className="mb-3 text-sm font-bold uppercase tracking-wider text-slate-500">
            All Results ({standings.length} {standings.length === 1 ? "player" : "players"})
          </h3>
          {standings.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 shadow-sm">
              No scores recorded yet.
            </div>
          ) : (
            <div className="space-y-2.5">
              {standings.map((e) => (
                <div
                  key={e.playerId}
                  className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-4 py-3.5 shadow-sm"
                >
                  <div className="flex min-w-0 items-center gap-3.5">
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-sm font-black ${
                        e.rank === 1
                          ? "bg-amber-400 text-slate-900"
                          : e.rank === 2
                            ? "bg-slate-200 text-slate-800"
                            : e.rank === 3
                              ? "bg-orange-400 text-white"
                              : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {e.rank}
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-base font-bold text-slate-900">{e.name}</div>
                      <div className="text-xs text-slate-500">{e.correctCount} correct</div>
                    </div>
                  </div>

                  <div className="text-right">
                    <div className="text-lg font-black text-slate-900">{e.score.toLocaleString()}</div>
                    {e.lastDelta > 0 && (
                      <div className="text-xs font-bold text-emerald-600">+{e.lastDelta}</div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

import { MessageSquare } from "lucide-react";

const CARD_TINTS = [
  "border-indigo-200/80 bg-indigo-50/60",
  "border-teal-200/80 bg-teal-50/60",
  "border-sky-200/80 bg-sky-50/60",
  "border-amber-200/80 bg-amber-50/60",
  "border-rose-200/80 bg-rose-50/60",
  "border-violet-200/80 bg-violet-50/60",
];

interface OpenTextWallProps {
  responses: string[];
}

export function OpenTextWall({ responses }: OpenTextWallProps) {
  if (responses.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-3xl border-2 border-dashed border-sky-200 bg-white/80 px-6 py-16 text-center backdrop-blur-sm">
        <div className="animate-float-slow mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-sky-50 text-sky-600">
          <MessageSquare className="h-7 w-7" />
        </div>
        <p className="text-base font-bold text-slate-800">Waiting for responses...</p>
        <p className="mt-1 text-sm text-slate-500">
          Anonymous answers will appear here as cards.
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-3xl border border-white/90 bg-white/90 p-5 shadow-xl shadow-sky-100/50 backdrop-blur-md sm:p-7">
      <div className="grid max-h-[420px] gap-3 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
        {responses.map((text, idx) => {
          const tint = CARD_TINTS[idx % CARD_TINTS.length];
          return (
            <div
              key={`${idx}-${text.slice(0, 12)}`}
              className={`animate-pop-in rounded-2xl border p-4 shadow-xs ${tint}`}
            >
              <p className="text-sm font-semibold leading-relaxed text-slate-800 sm:text-base">
                &ldquo;{text}&rdquo;
              </p>
            </div>
          );
        })}
      </div>
      <div className="mt-4 text-center text-xs font-semibold text-slate-400">
        {responses.length} anonymous {responses.length === 1 ? "response" : "responses"}
      </div>
    </div>
  );
}

import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Download, History, Loader2, Users, Calendar } from "lucide-react";
import type { SessionSummary } from "@panquiz/shared";
import { api } from "../lib/api";
import { useAuth } from "../context/AuthContext";

export function HistoryPage() {
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      navigate("/login", { replace: true });
      return;
    }
    let cancelled = false;
    setLoading(true);
    api
      .listSessions()
      .then((res) => {
        if (!cancelled) setSessions(res.sessions);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load history.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user, authLoading, navigate]);

  const handleDownload = async (session: SessionSummary) => {
    setDownloadingId(session.id);
    setError("");
    try {
      await api.downloadSessionCsv(session.id, session.quiz_title, session.room_code);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not download CSV.");
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="bg-app-gradient min-h-screen">
      <header className="sticky top-0 z-10 border-b border-indigo-200/60 bg-gradient-to-r from-indigo-100/90 via-sky-50/90 to-teal-100/90 shadow-xs backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <button
            onClick={() => navigate("/")}
            className="inline-flex cursor-pointer items-center gap-1.5 text-sm font-semibold text-slate-700 transition hover:text-slate-900"
          >
            <ArrowLeft className="h-4 w-4" />
            Back
          </button>
          <div className="flex items-center gap-2 text-base font-extrabold text-slate-900">
            <History className="h-5 w-5 text-indigo-600" />
            Session History
          </div>
          <div className="w-12" />
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        {error && (
          <div className="mb-4 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
            {error}
          </div>
        )}

        {loading ? (
          <div className="flex items-center justify-center rounded-3xl border border-white/80 bg-white/85 py-16 text-sm text-slate-500 shadow-lg backdrop-blur-md">
            <Loader2 className="mr-2 h-5 w-5 animate-spin text-indigo-600" />
            Loading past sessions...
          </div>
        ) : sessions.length === 0 ? (
          <div className="rounded-3xl border border-white/80 bg-white/85 px-6 py-16 text-center shadow-lg backdrop-blur-md">
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
              <History className="h-7 w-7" />
            </div>
            <h2 className="text-lg font-bold text-slate-900">No past sessions yet</h2>
            <p className="mt-1 text-sm text-slate-500">
              Completed quizzes and polls will appear here so you can re-download CSV reports anytime.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {sessions.map((s) => {
              const dateLabel = new Date(s.ended_at).toLocaleString(undefined, {
                dateStyle: "medium",
                timeStyle: "short",
              });
              return (
                <div
                  key={s.id}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/90 bg-white/90 p-5 shadow-md shadow-slate-200/50 backdrop-blur-sm"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-bold text-slate-900">{s.quiz_title}</h3>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          s.is_poll
                            ? "bg-teal-50 text-teal-700"
                            : "bg-indigo-50 text-indigo-700"
                        }`}
                      >
                        {s.is_poll ? "Poll" : "Quiz"}
                      </span>
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-bold text-slate-600">
                        {s.room_code}
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-4 text-xs font-medium text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3.5 w-3.5" />
                        {dateLabel}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Users className="h-3.5 w-3.5 text-emerald-600" />
                        {s.player_count} {s.player_count === 1 ? "player" : "players"}
                      </span>
                      <span>
                        {s.question_count} {s.is_poll ? (s.question_count === 1 ? "poll" : "polls") : s.question_count === 1 ? "question" : "questions"}
                      </span>
                    </div>
                  </div>

                  <button
                    onClick={() => void handleDownload(s)}
                    disabled={downloadingId === s.id}
                    className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-800 shadow-xs transition hover:bg-slate-50 disabled:opacity-60"
                  >
                    {downloadingId === s.id ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Download className="h-4 w-4" />
                    )}
                    Download CSV
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}

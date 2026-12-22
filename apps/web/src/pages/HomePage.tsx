import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import {
  Play,
  Plus,
  Pencil,
  Trash2,
  Zap,
  ArrowRight,
  Loader2,
  HelpCircle,
  BarChart2,
} from "lucide-react";
import { normalizeRoomCode, type QuizSummary } from "@panquiz/shared";
import { api } from "../lib/api";
import { saveHostToken } from "../lib/constants";

export function HomePage() {
  const navigate = useNavigate();
  const [code, setCode] = useState("");
  const [joinError, setJoinError] = useState("");

  const [quizzes, setQuizzes] = useState<QuizSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState("");
  const [launchingId, setLaunchingId] = useState<string | null>(null);

  const loadQuizzes = async () => {
    setLoading(true);
    setApiError("");
    try {
      const data = await api.listQuizzes();
      setQuizzes(data.quizzes);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : "Could not load quizzes.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadQuizzes();
  }, []);

  const handleJoinSubmit = (e: FormEvent) => {
    e.preventDefault();
    const clean = normalizeRoomCode(code);
    if (clean.length !== 6) {
      setJoinError("Please enter a valid 6-digit code.");
      return;
    }
    setJoinError("");
    navigate(`/play/${clean}`);
  };

  const handleLaunch = async (quizId: string) => {
    setLaunchingId(quizId);
    setApiError("");
    try {
      const res = await api.createRoom(quizId);
      saveHostToken(res.code, res.hostToken);
      navigate(`/host/${res.code}`);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : "Could not start the quiz.");
      setLaunchingId(null);
    }
  };

  const handleDelete = async (quiz: QuizSummary) => {
    if (!window.confirm(`Delete "${quiz.title}"?`)) return;
    try {
      await api.deleteQuiz(quiz.id);
      setQuizzes((prev) => prev.filter((q) => q.id !== quiz.id));
    } catch (err) {
      setApiError(err instanceof Error ? err.message : "Could not delete quiz.");
    }
  };

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Clean White Header */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 shadow-sm">
              <Zap className="h-5 w-5 text-white" />
            </div>
            <span className="text-xl font-extrabold tracking-tight text-slate-900">
              PanQuiz Live
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => navigate("/create-poll")}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-700 active:scale-[0.98]"
            >
              <BarChart2 className="h-4 w-4" />
              Create Poll
            </button>
            <button
              onClick={() => navigate("/create")}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 active:scale-[0.98]"
            >
              <Plus className="h-4 w-4" />
              Create Quiz
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
        <div className="grid items-start gap-8 lg:grid-cols-12">
          {/* Left Column: Join a Quiz */}
          <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8 lg:col-span-4">
            <h1 className="text-2xl font-bold text-slate-900">Join a Quiz</h1>
            <p className="mt-1.5 text-sm text-slate-500">
              Enter the 6-digit code shown on the host&apos;s screen.
            </p>

            <form onSubmit={handleJoinSubmit} className="mt-6 space-y-3.5">
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={code}
                onChange={(e) => {
                  setCode(normalizeRoomCode(e.target.value));
                  if (joinError) setJoinError("");
                }}
                placeholder="123456"
                className="w-full rounded-2xl border border-slate-300 bg-slate-50 px-4 py-4 text-center font-mono text-3xl font-extrabold tracking-[0.28em] text-slate-900 placeholder:tracking-[0.2em] placeholder:text-slate-300 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-indigo-100"
              />
              {joinError && (
                <p className="text-center text-xs font-medium text-rose-600">{joinError}</p>
              )}
              <button
                type="submit"
                className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 py-3.5 text-base font-bold text-white shadow-sm transition hover:bg-emerald-700 active:scale-[0.99]"
              >
                Join Quiz
                <ArrowRight className="h-5 w-5" />
              </button>
            </form>
          </section>

          {/* Right Column: Your Quizzes & Polls */}
          <section className="lg:col-span-8">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-xl font-bold text-slate-900">Your Quizzes &amp; Polls</h2>
              <span className="rounded-full bg-slate-200/70 px-3 py-1 text-xs font-semibold text-slate-600">
                {quizzes.length} {quizzes.length === 1 ? "item" : "items"}
              </span>
            </div>

            {apiError && (
              <div className="mb-4 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
                {apiError}
              </div>
            )}

            {loading ? (
              <div className="flex items-center justify-center rounded-3xl border border-slate-200 bg-white py-16 text-sm text-slate-500 shadow-sm">
                <Loader2 className="mr-2 h-5 w-5 animate-spin text-indigo-600" />
                Loading quizzes...
              </div>
            ) : quizzes.length === 0 ? (
              <div className="rounded-3xl border-2 border-dashed border-slate-300 bg-white px-6 py-16 text-center">
                <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
                  <HelpCircle className="h-6 w-6" />
                </div>
                <h3 className="text-base font-bold text-slate-900">No quizzes or polls yet</h3>
                <p className="mt-1 text-sm text-slate-500">
                  Create a quiz or live poll to start hosting sessions.
                </p>
                <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    onClick={() => navigate("/create-poll")}
                    className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-700"
                  >
                    <BarChart2 className="h-4 w-4" />
                    Create Poll
                  </button>
                  <button
                    onClick={() => navigate("/create")}
                    className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700"
                  >
                    <Plus className="h-4 w-4" />
                    Create Quiz
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                {quizzes.map((quiz) => {
                  const isPoll = Boolean(quiz.isPoll);
                  return (
                  <div
                    key={quiz.id}
                    className={`flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:shadow-md ${
                      isPoll ? "hover:border-teal-300" : "hover:border-indigo-300"
                    }`}
                  >
                    <div>
                      <div className="mb-2 flex items-start justify-between gap-2">
                        <h3 className="text-base font-bold text-slate-900">{quiz.title}</h3>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                              isPoll
                                ? "bg-teal-50 text-teal-700"
                                : "bg-indigo-50 text-indigo-700"
                            }`}
                          >
                            {isPoll ? "Poll" : "Quiz"}
                          </span>
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                            {quiz.questionCount}
                          </span>
                        </div>
                      </div>
                      <p className="line-clamp-2 text-sm text-slate-500">
                        {quiz.description || (isPoll ? "Anonymous live poll" : "Multiple choice quiz")}
                      </p>
                    </div>

                    <div className="mt-5 flex items-center gap-2">
                      <button
                        onClick={() => void handleLaunch(quiz.id)}
                        disabled={launchingId === quiz.id}
                        className={`flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-sm font-semibold text-white transition disabled:opacity-60 ${
                          isPoll
                            ? "bg-teal-600 hover:bg-teal-700"
                            : "bg-indigo-600 hover:bg-indigo-700"
                        }`}
                      >
                        {launchingId === quiz.id ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Play className="h-4 w-4 fill-current" />
                        )}
                        {isPoll ? "Start Poll" : "Host Live"}
                      </button>
                      <button
                        onClick={() => navigate(`/edit/${quiz.id}`)}
                        title={isPoll ? "Edit poll" : "Edit quiz"}
                        className="cursor-pointer rounded-xl border border-slate-200 bg-white p-2.5 text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        onClick={() => void handleDelete(quiz)}
                        title={isPoll ? "Delete poll" : "Delete quiz"}
                        className="cursor-pointer rounded-xl border border-slate-200 bg-white p-2.5 text-slate-500 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}

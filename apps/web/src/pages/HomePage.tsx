import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import {
  Play,
  Plus,
  Pencil,
  Trash2,
  ArrowRight,
  Loader2,
  HelpCircle,
  BarChart2,
  Search,
  X,
  LogIn,
  LogOut,
  Lock,
  UserPlus,
  Copy,
  History,
} from "lucide-react";
import { normalizeRoomCode, type QuizSummary } from "@panquiz/shared";
import { api } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { saveHostToken } from "../lib/constants";

export function HomePage() {
  const navigate = useNavigate();
  const { user, loading: authLoading, logout } = useAuth();
  const [code, setCode] = useState("");
  const [joinError, setJoinError] = useState("");

  const [quizzes, setQuizzes] = useState<QuizSummary[]>([]);
  const [filter, setFilter] = useState<"all" | "quiz" | "poll">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [apiError, setApiError] = useState("");
  const [launchingId, setLaunchingId] = useState<string | null>(null);
  const [duplicatingId, setDuplicatingId] = useState<string | null>(null);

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
    if (authLoading) return;
    if (!user) {
      setQuizzes([]);
      setLoading(false);
      return;
    }
    void loadQuizzes();
  }, [user, authLoading]);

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

  const handleDuplicate = async (quiz: QuizSummary) => {
    setDuplicatingId(quiz.id);
    setApiError("");
    try {
      const res = await api.duplicateQuiz(quiz.id);
      setQuizzes((prev) => [res.quiz, ...prev]);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : "Could not duplicate item.");
    } finally {
      setDuplicatingId(null);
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

  const quizCount = quizzes.filter((q) => !q.isPoll).length;
  const pollCount = quizzes.filter((q) => Boolean(q.isPoll)).length;
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredQuizzes = quizzes.filter((q) => {
    if (filter === "quiz" && q.isPoll) return false;
    if (filter === "poll" && !q.isPoll) return false;
    if (!normalizedQuery) return true;
    return (
      q.title.toLowerCase().includes(normalizedQuery) ||
      (q.description ?? "").toLowerCase().includes(normalizedQuery)
    );
  });

  return (
    <div className="bg-app-gradient min-h-screen">
      {/* Soft Pastel Gradient Header */}
      <header className="sticky top-0 z-10 border-b border-indigo-200/60 bg-gradient-to-r from-indigo-100/90 via-sky-50/90 to-teal-100/90 shadow-xs backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <img
              src="/logo.png"
              alt="jkquiz.com logo"
              className="h-11 w-11 rounded-xl bg-white/90 object-contain p-0.5 shadow-sm ring-1 ring-slate-200/80"
            />
            <span className="text-xl font-extrabold tracking-tight text-slate-900">
              JKquiz
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {user ? (
              <>
                <span className="hidden items-center gap-1.5 rounded-full border border-indigo-200/80 bg-white/90 px-3.5 py-1.5 text-xs font-semibold text-slate-600 shadow-xs backdrop-blur-sm sm:inline-flex">
                  <span aria-hidden="true">👋</span>
                  <span>Welcome!</span>
                  <span className="bg-gradient-to-r from-indigo-600 via-violet-600 to-teal-600 bg-clip-text font-extrabold text-transparent">
                    {user.name}
                  </span>
                  <span aria-hidden="true">✨</span>
                </span>
                <button
                  onClick={() => navigate("/history")}
                  title="Session History"
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white/90 px-3 py-2 text-sm font-semibold text-slate-700 shadow-xs transition hover:bg-white hover:text-slate-900"
                >
                  <History className="h-4 w-4 text-indigo-600" />
                  <span className="hidden md:inline">History</span>
                </button>
                <button
                  onClick={() => navigate("/create-poll")}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-700 active:scale-[0.98]"
                >
                  <BarChart2 className="h-4 w-4" />
                  Create Poll
                </button>
                <button
                  onClick={() => navigate("/create")}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 active:scale-[0.98]"
                >
                  <Plus className="h-4 w-4" />
                  Create Quiz
                </button>
                <button
                  onClick={() => void logout()}
                  title="Sign out"
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-gradient-to-r from-rose-500 to-orange-500 px-3.5 py-2 text-sm font-semibold text-white shadow-sm shadow-rose-200/80 transition hover:from-rose-600 hover:to-orange-600 active:scale-[0.98]"
                >
                  <LogOut className="h-4 w-4" />
                  <span className="hidden sm:inline">Logout</span>
                </button>
              </>
            ) : (
              <button
                onClick={() => navigate("/login")}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 active:scale-[0.98]"
              >
                <LogIn className="h-4 w-4" />
                Host Sign In
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
        <div className="grid items-start gap-8 lg:grid-cols-12">
          {/* Left Column: Join a Quiz */}
          <section className="rounded-3xl border border-white/80 bg-white/85 p-6 shadow-xl shadow-indigo-100/60 backdrop-blur-md sm:p-8 lg:col-span-4">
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

          {/* Right Column: Your Quizzes & Polls (Protected by Host Login) */}
          <section className="lg:col-span-8">
            {authLoading ? (
              <div className="flex items-center justify-center rounded-3xl border border-slate-200 bg-white py-16 text-sm text-slate-500 shadow-sm">
                <Loader2 className="mr-2 h-5 w-5 animate-spin text-indigo-600" />
                Loading...
              </div>
            ) : !user ? (
              <div className="rounded-3xl border border-white/80 bg-white/85 px-6 py-14 text-center shadow-xl shadow-indigo-100/50 backdrop-blur-md sm:px-10">
                <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
                  <Lock className="h-7 w-7" />
                </div>
                <h2 className="text-2xl font-bold text-slate-900">Create &amp; Host Your Own</h2>
                <p className="mx-auto mt-2 max-w-md text-sm text-slate-500">
                  Sign in to create private quizzes and live polls. Only you can view, edit, and host your content.
                </p>
                <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                  <button
                    onClick={() => navigate("/login")}
                    className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-indigo-600 px-6 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-indigo-700"
                  >
                    <LogIn className="h-4 w-4" />
                    Sign In
                  </button>
                  <button
                    onClick={() => navigate("/signup")}
                    className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-white px-6 py-3 text-sm font-bold text-slate-800 transition hover:bg-slate-50"
                  >
                    <UserPlus className="h-4 w-4" />
                    Create Account
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <h2 className="text-xl font-bold text-slate-900">Your Quizzes &amp; Polls</h2>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 text-xs font-semibold shadow-xs">
                      <button
                        type="button"
                        onClick={() => setFilter("all")}
                        className={`cursor-pointer rounded-lg px-2.5 py-1.5 transition ${filter === "all"
                          ? "bg-slate-900 text-white"
                          : "text-slate-600 hover:text-slate-900"
                          }`}
                      >
                        All ({quizzes.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setFilter("quiz")}
                        className={`cursor-pointer rounded-lg px-2.5 py-1.5 transition ${filter === "quiz"
                          ? "bg-indigo-600 text-white"
                          : "text-slate-600 hover:text-indigo-700"
                          }`}
                      >
                        Quizzes ({quizCount})
                      </button>
                      <button
                        type="button"
                        onClick={() => setFilter("poll")}
                        className={`cursor-pointer rounded-lg px-2.5 py-1.5 transition ${filter === "poll"
                          ? "bg-teal-600 text-white"
                          : "text-slate-600 hover:text-teal-700"
                          }`}
                      >
                        Polls ({pollCount})
                      </button>
                    </div>

                    <div className="relative min-w-[180px] flex-1 sm:w-52 sm:flex-none">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search..."
                        className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-8 text-xs font-medium text-slate-900 placeholder:text-slate-400 shadow-xs focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                      />
                      {searchQuery && (
                        <button
                          type="button"
                          onClick={() => setSearchQuery("")}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer text-slate-400 hover:text-slate-700"
                          aria-label="Clear search"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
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
                ) : filteredQuizzes.length === 0 ? (
                  <div className="rounded-3xl border border-slate-200 bg-white px-6 py-12 text-center shadow-sm">
                    <p className="text-sm font-semibold text-slate-700">No matching items found.</p>
                    <p className="mt-1 text-xs text-slate-500">
                      Try a different keyword or switch back to All.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setFilter("all");
                        setSearchQuery("");
                      }}
                      className="mt-4 cursor-pointer rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                    >
                      Clear Filters
                    </button>
                  </div>
                ) : (
                  <div className="grid gap-4 sm:grid-cols-2">
                    {filteredQuizzes.map((quiz) => {
                      const isPoll = Boolean(quiz.isPoll);
                      const quizCount = quizzes.filter((q) => !q.isPoll).length;
                      const pollCount = quizzes.filter((q) => Boolean(q.isPoll)).length;
                      const normalizedQuery = searchQuery.trim().toLowerCase();
                      const filteredQuizzes = quizzes.filter((q) => {
                        if (filter === "quiz" && q.isPoll) return false;
                        if (filter === "poll" && !q.isPoll) return false;
                        if (!normalizedQuery) return true;
                        return (
                          q.title.toLowerCase().includes(normalizedQuery) ||
                          (q.description ?? "").toLowerCase().includes(normalizedQuery)
                        );
                      });

                      return (
                        <div
                          key={quiz.id}
                          className={`flex flex-col justify-between rounded-2xl border border-white/80 bg-white/90 p-5 shadow-md shadow-slate-200/50 backdrop-blur-sm transition hover:-translate-y-0.5 hover:shadow-lg ${isPoll ? "hover:border-teal-300" : "hover:border-indigo-300"
                            }`}
                        >
                          <div>
                            <div className="mb-2 flex items-start justify-between gap-2">
                              <h3 className="text-base font-bold text-slate-900">{quiz.title}</h3>
                              <div className="flex shrink-0 items-center gap-1.5">
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${isPoll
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
                              className={`flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-sm font-semibold text-white transition disabled:opacity-60 ${isPoll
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
                              onClick={() => void handleDuplicate(quiz)}
                              disabled={duplicatingId === quiz.id}
                              title={isPoll ? "Duplicate poll" : "Duplicate quiz"}
                              className="cursor-pointer rounded-xl border border-slate-200 bg-white p-2.5 text-slate-600 transition hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700 disabled:opacity-50"
                            >
                              {duplicatingId === quiz.id ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <Copy className="h-4 w-4" />
                              )}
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
              </>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}

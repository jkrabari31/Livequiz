import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Plus,
  Trash2,
  CheckCircle2,
  Save,
  Play,
  Loader2,
  Clock,
  Award,
  Upload,
  Download,
  Cloud,
  MessageSquare,
  Star,
  BarChart2,
  ToggleLeft,
} from "lucide-react";
import {
  getRatingScaleMax,
  isPollQuestionType,
  isTrueFalseQuestion,
  validateQuizInput,
  type QuestionType,
  type QuizQuestion,
} from "@panquiz/shared";
import { api } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { downloadSampleQuizCsv, parseQuestionsCsv } from "../lib/csv";
import { OPTION_STYLES, saveHostToken } from "../lib/constants";

function makeEmptyQuestion(index: number, type: QuestionType): QuizQuestion {
  if (type === "word_cloud" || type === "open_text") {
    return {
      id: `q-${Date.now()}-${index}`,
      type,
      prompt: "",
      options: [],
      correctAnswer: -1,
      timeLimitSec: 30,
      points: 1000,
    };
  }
  if (type === "rating") {
    return {
      id: `q-${Date.now()}-${index}`,
      type: "rating",
      prompt: "",
      options: ["1", "2", "3", "4", "5"],
      correctAnswer: -1,
      timeLimitSec: 20,
      points: 1000,
      config: { scaleMax: 5 },
    };
  }
  return {
    id: `q-${Date.now()}-${index}`,
    type,
    prompt: "",
    options: ["", "", "", ""],
    correctAnswer: type === "poll" ? -1 : 0,
    timeLimitSec: 15,
    points: 1000,
  };
}

function makeTrueFalseQuestion(index: number, timeLimitSec: number, points: number): QuizQuestion {
  return {
    id: `q-${Date.now()}-${index}`,
    type: "mcq",
    prompt: "",
    options: ["True", "False"],
    correctAnswer: 0,
    timeLimitSec,
    points,
    config: { subtype: "true_false" },
  };
}

export function QuizEditorPage({ mode = "mcq" }: { mode?: QuestionType }) {
  const { id } = useParams<{ id: string }>();
  const isEditing = Boolean(id);
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();

  useEffect(() => {
    if (!authLoading && !user) {
      navigate("/login", { replace: true });
    }
  }, [authLoading, user, navigate]);

  const [editorMode, setEditorMode] = useState<QuestionType>(mode);
  const isPollMode = editorMode === "poll";

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [globalTimeLimitSec, setGlobalTimeLimitSec] = useState(15);
  const [globalPoints, setGlobalPoints] = useState(1000);
  const [questions, setQuestions] = useState<QuizQuestion[]>([makeEmptyQuestion(1, mode)]);
  const [loading, setLoading] = useState(isEditing);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [importNotice, setImportNotice] = useState<{
    message: string;
    warnings: string[];
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleCsvFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setError("");
    setImportNotice(null);

    try {
      const text = await file.text();
      const { questions: imported, errors } = parseQuestionsCsv(text);

      if (imported.length === 0) {
        setError(errors[0] ?? "No valid questions found in this CSV file.");
        return;
      }

      const normalized = imported.map((q) => ({
        ...q,
        timeLimitSec: globalTimeLimitSec,
        points: globalPoints,
      }));

      setQuestions((prev) => {
        const isSingleBlank =
          prev.length === 1 &&
          !prev[0].prompt.trim() &&
          prev[0].options.every((o) => !o.trim());
        return isSingleBlank ? normalized : [...prev, ...normalized];
      });

      setImportNotice({
        message: `Imported ${normalized.length} ${normalized.length === 1 ? "question" : "questions"} from ${file.name}.`,
        warnings: errors,
      });
    } catch {
      setError("Could not read this CSV file.");
    }
  };

  useEffect(() => {
    if (!id) {
      setEditorMode(mode);
      setTitle("");
      setDescription("");
      setQuestions([makeEmptyQuestion(1, mode)]);
      setError("");
      setImportNotice(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    api
      .getQuiz(id)
      .then(({ quiz }) => {
        if (cancelled) return;
        const detectedPoll =
          quiz.questions.length > 0 && quiz.questions.every((q) => isPollQuestionType(q.type));
        setEditorMode(detectedPoll ? "poll" : "mcq");
        setTitle(quiz.title);
        setDescription(quiz.description);
        setQuestions(quiz.questions);
        if (quiz.questions.length > 0) {
          setGlobalTimeLimitSec(quiz.questions[0].timeLimitSec);
          setGlobalPoints(quiz.questions[0].points);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id, mode]);

  const updateQuestion = (index: number, patch: Partial<QuizQuestion>) => {
    setQuestions((prev) => prev.map((q, i) => (i === index ? { ...q, ...patch } : q)));
  };

  const updateOption = (qIdx: number, optIdx: number, value: string) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIdx) return q;
        const options = [...q.options];
        options[optIdx] = value;
        return { ...q, options };
      })
    );
  };

  const addOption = (qIdx: number) => {
    setQuestions((prev) =>
      prev.map((q, i) => (i === qIdx && q.options.length < 4 ? { ...q, options: [...q.options, ""] } : q))
    );
  };

  const removeOption = (qIdx: number, optIdx: number) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIdx || q.options.length <= 2) return q;
        const options = q.options.filter((_, j) => j !== optIdx);
        let correctAnswer = q.correctAnswer;
        if (correctAnswer === optIdx) correctAnswer = 0;
        else if (correctAnswer > optIdx) correctAnswer -= 1;
        return { ...q, options, correctAnswer };
      })
    );
  };

  const handleGlobalTimerChange = (timeLimitSec: number) => {
    setGlobalTimeLimitSec(timeLimitSec);
    setQuestions((prev) => prev.map((q) => ({ ...q, timeLimitSec })));
  };

  const handleGlobalPointsChange = (points: number) => {
    setGlobalPoints(points);
    setQuestions((prev) => prev.map((q) => ({ ...q, points })));
  };

  const saveQuiz = async (launchAfter: boolean) => {
    const syncedQuestions = questions.map((q) => {
      const qType: QuestionType = isPollMode
        ? isPollQuestionType(q.type)
          ? q.type
          : "poll"
        : "mcq";
      return {
        ...q,
        type: qType,
        correctAnswer: isPollMode ? -1 : q.correctAnswer >= 0 ? q.correctAnswer : 0,
        timeLimitSec: globalTimeLimitSec,
        points: globalPoints,
      };
    });
    const payload = { title, description, questions: syncedQuestions };
    const validationError = validateQuizInput(payload);
    if (validationError) {
      setError(validationError);
      return;
    }

    setSaving(true);
    setError("");
    try {
      const saved = isEditing && id ? await api.updateQuiz(id, payload) : await api.createQuiz(payload);
      if (launchAfter) {
        const room = await api.createRoom(saved.quiz.id);
        saveHostToken(room.code, room.hostToken);
        navigate(`/host/${room.code}`);
      } else {
        navigate("/");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save quiz.");
      setSaving(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void saveQuiz(false);
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        <Loader2 className="mr-2 h-5 w-5 animate-spin text-indigo-600" />
        Loading quiz...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-16">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <button
            onClick={() => navigate("/")}
            className="inline-flex cursor-pointer items-center gap-1.5 text-sm font-semibold text-slate-600 transition hover:text-slate-900"
          >
            <ArrowLeft className="h-4 w-4" />
            Back
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => void saveQuiz(false)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              Save
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void saveQuiz(true)}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold text-white shadow-sm transition disabled:opacity-60 ${isPollMode
                ? "bg-teal-600 hover:bg-teal-700"
                : "bg-indigo-600 hover:bg-indigo-700"
                }`}
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Play className="h-4 w-4 fill-current" />
              )}
              {isPollMode ? "Save & Start Poll" : "Save & Host"}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
        <div className="mb-6 flex items-center gap-3">
          <h1 className="text-2xl font-bold text-slate-900">
            {isEditing
              ? isPollMode
                ? "Edit Poll"
                : "Edit Quiz"
              : isPollMode
                ? "Create New Poll"
                : "Create New Quiz"}
          </h1>
          <span
            className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${isPollMode ? "bg-teal-50 text-teal-700" : "bg-indigo-50 text-indigo-700"
              }`}
          >
            {isPollMode ? "Anonymous Voting" : "Scored Quiz"}
          </span>
        </div>

        {error && (
          <div className="mb-5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
            {error}
          </div>
        )}

        {importNotice && (
          <div className="mb-5 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            <div className="font-semibold">{importNotice.message}</div>
            {importNotice.warnings.length > 0 && (
              <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-xs text-amber-800">
                {importNotice.warnings.slice(0, 5).map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
                {importNotice.warnings.length > 5 && (
                  <li>And {importNotice.warnings.length - 5} more warnings...</li>
                )}
              </ul>
            )}
          </div>
        )}

        {/* CSV Bulk Import Bar (Quiz mode only) */}
        {!isPollMode && (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-sm">
            <div>
              <div className="text-sm font-bold text-slate-900">Import Questions from CSV</div>
              <p className="text-xs text-slate-500">
                All imported questions use the global timer ({globalTimeLimitSec}s) and points ({globalPoints} pts).
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => void handleCsvFileChange(e)}
                className="hidden"
              />
              <button
                type="button"
                onClick={downloadSampleQuizCsv}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                Sample CSV
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
              >
                <Upload className="h-3.5 w-3.5" />
                Import CSV
              </button>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="space-y-4 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <div>
              <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500">
                {isPollMode ? "Poll Title *" : "Quiz Title *"}
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={isPollMode ? "e.g., Team Lunch Vote" : "e.g., Weekly Team Trivia"}
                className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-base font-semibold text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-100"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500">
                Description (Optional)
              </label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={
                  isPollMode ? "Add a short note about this poll" : "Add a short note about this quiz"
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-100"
              />
            </div>

            <div className={`grid gap-4 border-t border-slate-100 pt-4 ${isPollMode ? "sm:grid-cols-1" : "sm:grid-cols-2"}`}>
              <div>
                <label className="mb-1.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                  <Clock className={`h-3.5 w-3.5 ${isPollMode ? "text-teal-600" : "text-indigo-600"}`} />
                  {isPollMode ? "Timer (All Polls)" : "Timer (All Questions)"}
                </label>
                <select
                  value={globalTimeLimitSec}
                  onChange={(e) => handleGlobalTimerChange(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-indigo-100"
                >
                  {[5, 10, 12, 15, 20, 30, 45, 60, 90, 120].map((sec) => (
                    <option key={sec} value={sec}>
                      {sec} seconds
                    </option>
                  ))}
                </select>
              </div>

              {!isPollMode && (
                <div>
                  <label className="mb-1.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                    <Award className="h-3.5 w-3.5 text-amber-500" />
                    Points (All Questions)
                  </label>
                  <select
                    value={globalPoints}
                    onChange={(e) => handleGlobalPointsChange(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-indigo-100"
                  >
                    {[50, 100, 250500, 1000, 1500, 2000].map((pts) => (
                      <option key={pts} value={pts}>
                        {pts} points
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          </div>

          {questions.map((q, qIdx) => {
            const isTF = isTrueFalseQuestion(q);
            const isWordCloud = q.type === "word_cloud";
            const isOpenText = q.type === "open_text";
            const isRating = q.type === "rating";
            const scaleMax = getRatingScaleMax(q);

            const badgeLabel = isTF
              ? "True / False"
              : isWordCloud
                ? "Word Cloud"
                : isOpenText
                  ? "Open Text"
                  : isRating
                    ? `Rating 1–${scaleMax}`
                    : isPollMode
                      ? "Choice Poll"
                      : "MCQ";

            return (
              <div
                key={q.id}
                className="animate-pop-in space-y-4 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`flex h-7 w-7 items-center justify-center rounded-lg text-xs font-bold text-white ${isPollMode ? "bg-teal-600" : isTF ? "bg-emerald-600" : "bg-indigo-600"
                        }`}
                    >
                      {qIdx + 1}
                    </span>
                    <span className="text-sm font-bold text-slate-900">
                      {isPollMode ? `Poll ${qIdx + 1}` : `Question ${qIdx + 1}`}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${isTF
                        ? "bg-emerald-50 text-emerald-700"
                        : isWordCloud
                          ? "bg-violet-50 text-violet-700"
                          : isOpenText
                            ? "bg-sky-50 text-sky-700"
                            : isRating
                              ? "bg-amber-50 text-amber-700"
                              : isPollMode
                                ? "bg-teal-50 text-teal-700"
                                : "bg-indigo-50 text-indigo-700"
                        }`}
                    >
                      {badgeLabel}
                    </span>
                  </div>

                  {questions.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setQuestions((prev) => prev.filter((_, i) => i !== qIdx))}
                      className="cursor-pointer rounded-xl p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                      title={isPollMode ? "Delete poll" : "Delete question"}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>

                <textarea
                  rows={2}
                  value={q.prompt}
                  onChange={(e) => updateQuestion(qIdx, { prompt: e.target.value })}
                  placeholder={
                    isTF
                      ? "Type a True / False statement..."
                      : isWordCloud
                        ? "e.g., In one word, how do you feel today?"
                        : isOpenText
                          ? "e.g., What topic should we cover next?"
                          : isRating
                            ? "e.g., How would you rate today's session?"
                            : isPollMode
                              ? "Type your poll question here..."
                              : "Type your question here..."
                  }
                  className="w-full resize-none rounded-2xl border border-slate-300 bg-white px-4 py-3 text-base font-medium text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-100"
                />

                {/* True / False Selector */}
                {isTF && (
                  <div className="space-y-2">
                    <div className="text-xs font-medium text-slate-500">
                      Click the correct answer
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => updateQuestion(qIdx, { correctAnswer: 0 })}
                        className={`flex cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 py-4 text-base font-extrabold transition ${q.correctAnswer === 0
                          ? "border-emerald-500 bg-emerald-500 text-white shadow-md shadow-emerald-200"
                          : "border-emerald-200 bg-emerald-50/60 text-emerald-700 hover:bg-emerald-100"
                          }`}
                      >
                        <CheckCircle2 className="h-5 w-5" />
                        True
                      </button>
                      <button
                        type="button"
                        onClick={() => updateQuestion(qIdx, { correctAnswer: 1 })}
                        className={`flex cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 py-4 text-base font-extrabold transition ${q.correctAnswer === 1
                          ? "border-rose-500 bg-rose-500 text-white shadow-md shadow-rose-200"
                          : "border-rose-200 bg-rose-50/60 text-rose-700 hover:bg-rose-100"
                          }`}
                      >
                        <CheckCircle2 className="h-5 w-5" />
                        False
                      </button>
                    </div>
                  </div>
                )}

                {/* Word Cloud Info */}
                {isWordCloud && (
                  <div className="flex items-center gap-3 rounded-2xl border border-violet-200 bg-violet-50/60 px-4 py-3 text-xs font-medium text-violet-800">
                    <Cloud className="h-5 w-5 shrink-0 text-violet-600" />
                    <span>
                      Audience types 1–2 short words (max 25 chars). Popular words automatically grow bigger live on your screen.
                    </span>
                  </div>
                )}

                {/* Open Text Info */}
                {isOpenText && (
                  <div className="flex items-center gap-3 rounded-2xl border border-sky-200 bg-sky-50/60 px-4 py-3 text-xs font-medium text-sky-800">
                    <MessageSquare className="h-5 w-5 shrink-0 text-sky-600" />
                    <span>
                      Audience submits a short anonymous answer (max 200 chars). Responses appear live as cards.
                    </span>
                  </div>
                )}

                {/* Rating Scale Selector (1–5 or 1–10) */}
                {isRating && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/60 px-4 py-3">
                    <div className="flex items-center gap-2 text-xs font-semibold text-amber-800">
                      <Star className="h-4 w-4 fill-amber-400 text-amber-500" />
                      Choose rating scale:
                    </div>
                    <div className="inline-flex rounded-xl border border-amber-200 bg-white p-1 text-xs font-bold">
                      {([5, 10] as const).map((max) => (
                        <button
                          key={max}
                          type="button"
                          onClick={() =>
                            updateQuestion(qIdx, {
                              options: Array.from({ length: max }, (_, idx) => String(idx + 1)),
                              config: { ...q.config, scaleMax: max },
                            })
                          }
                          className={`cursor-pointer rounded-lg px-3 py-1 transition ${scaleMax === max
                            ? "bg-amber-500 text-white shadow-xs"
                            : "text-slate-600 hover:text-slate-900"
                            }`}
                        >
                          1 – {max}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Standard MCQ / Choice Poll Options */}
                {!isTF && !isWordCloud && !isOpenText && !isRating && (
                  <div className="space-y-2.5">
                    <div className="text-xs font-medium text-slate-500">
                      {isPollMode
                        ? "Options for audience voting (no right answer)"
                        : "Select the checkmark next to the correct answer"}
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {q.options.map((opt, optIdx) => {
                        const style = OPTION_STYLES[optIdx] ?? OPTION_STYLES[0];
                        const isCorrect = !isPollMode && q.correctAnswer === optIdx;
                        return (
                          <div
                            key={optIdx}
                            className={`flex items-center gap-2 rounded-2xl border p-2 transition ${isCorrect
                              ? "border-emerald-400 bg-emerald-50 ring-2 ring-emerald-200"
                              : "border-slate-200 bg-slate-50"
                              }`}
                          >
                            {!isPollMode && (
                              <button
                                type="button"
                                onClick={() => updateQuestion(qIdx, { correctAnswer: optIdx })}
                                title="Mark as correct"
                                className={`flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl transition ${isCorrect
                                  ? "bg-emerald-600 text-white"
                                  : "bg-white text-slate-400 ring-1 ring-slate-200 hover:text-slate-700"
                                  }`}
                              >
                                <CheckCircle2 className="h-5 w-5" />
                              </button>
                            )}
                            <span className={`rounded-md px-1.5 py-0.5 text-xs font-bold ${style.badge}`}>
                              {style.label}
                            </span>
                            <input
                              type="text"
                              value={opt}
                              onChange={(e) => updateOption(qIdx, optIdx, e.target.value)}
                              placeholder={`Option ${style.label}`}
                              className="min-w-0 flex-1 bg-transparent px-1 py-1 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none"
                            />
                            {q.options.length > 2 && (
                              <button
                                type="button"
                                onClick={() => removeOption(qIdx, optIdx)}
                                className="cursor-pointer p-1 text-slate-400 hover:text-rose-600"
                                title="Remove option"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {q.options.length < 4 && (
                      <button
                        type="button"
                        onClick={() => addOption(qIdx)}
                        className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-700"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add Option
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {isPollMode ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <button
                type="button"
                onClick={() =>
                  setQuestions((prev) => [
                    ...prev,
                    { ...makeEmptyQuestion(prev.length + 1, "poll"), timeLimitSec: globalTimeLimitSec, points: globalPoints },
                  ])
                }
                className="flex cursor-pointer items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-teal-300 bg-white py-3.5 text-xs font-bold text-teal-700 transition hover:border-teal-400 hover:bg-teal-50 sm:text-sm"
              >
                <BarChart2 className="h-4 w-4" />
                Choice Poll
              </button>
              <button
                type="button"
                onClick={() =>
                  setQuestions((prev) => [
                    ...prev,
                    { ...makeEmptyQuestion(prev.length + 1, "word_cloud"), timeLimitSec: globalTimeLimitSec, points: globalPoints },
                  ])
                }
                className="flex cursor-pointer items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-violet-300 bg-white py-3.5 text-xs font-bold text-violet-700 transition hover:border-violet-400 hover:bg-violet-50 sm:text-sm"
              >
                <Cloud className="h-4 w-4" />
                Word Cloud
              </button>
              <button
                type="button"
                onClick={() =>
                  setQuestions((prev) => [
                    ...prev,
                    { ...makeEmptyQuestion(prev.length + 1, "open_text"), timeLimitSec: globalTimeLimitSec, points: globalPoints },
                  ])
                }
                className="flex cursor-pointer items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-sky-300 bg-white py-3.5 text-xs font-bold text-sky-700 transition hover:border-sky-400 hover:bg-sky-50 sm:text-sm"
              >
                <MessageSquare className="h-4 w-4" />
                Open Text
              </button>
              <button
                type="button"
                onClick={() =>
                  setQuestions((prev) => [
                    ...prev,
                    { ...makeEmptyQuestion(prev.length + 1, "rating"), timeLimitSec: globalTimeLimitSec, points: globalPoints },
                  ])
                }
                className="flex cursor-pointer items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-amber-300 bg-white py-3.5 text-xs font-bold text-amber-700 transition hover:border-amber-400 hover:bg-amber-50 sm:text-sm"
              >
                <Star className="h-4 w-4" />
                Rating Scale
              </button>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() =>
                  setQuestions((prev) => [
                    ...prev,
                    {
                      ...makeEmptyQuestion(prev.length + 1, "mcq"),
                      timeLimitSec: globalTimeLimitSec,
                      points: globalPoints,
                    },
                  ])
                }
                className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-indigo-300 bg-white py-4 text-sm font-bold text-indigo-700 transition hover:border-indigo-400 hover:bg-indigo-50/60"
              >
                <Plus className="h-4 w-4" />
                Add MCQ Question
              </button>
              <button
                type="button"
                onClick={() =>
                  setQuestions((prev) => [
                    ...prev,
                    makeTrueFalseQuestion(prev.length + 1, globalTimeLimitSec, globalPoints),
                  ])
                }
                className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-emerald-300 bg-white py-4 text-sm font-bold text-emerald-700 transition hover:border-emerald-400 hover:bg-emerald-50/60"
              >
                <ToggleLeft className="h-4 w-4" />
                Add True / False
              </button>
            </div>
          )}
        </form>
      </main>
    </div>
  );
}

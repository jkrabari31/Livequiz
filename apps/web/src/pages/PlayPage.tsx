import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  Lock,
  CheckCircle2,
  XCircle,
  Clock,
  Trophy,
  Flame,
  Loader2,
  ArrowRight,
  WifiOff,
} from "lucide-react";
import {
  REACTION_EMOJIS,
  getRatingScaleMax,
  isPollQuestionType,
  isTrueFalseQuestion,
  isValidPlayerName,
  normalizeRoomCode,
  sanitizePlayerName,
  type ClientToServerMessage,
  type PlayerReveal,
  type PlayerState,
  type ReactionEmoji,
  type ServerToClientMessage,
} from "@panquiz/shared";
import { getRoomWsUrl } from "../lib/api";
import { getOrCreatePlayerId, OPTION_STYLES } from "../lib/constants";
import { useCountdown } from "../hooks/useCountdown";

const LAST_NAME_KEY = "panquiz_player_name";

export function PlayPage() {
  const { code: routeCode } = useParams<{ code?: string }>();
  const navigate = useNavigate();

  const [codeInput, setCodeInput] = useState(() => normalizeRoomCode(routeCode ?? ""));
  const [nameInput, setNameInput] = useState(() => localStorage.getItem(LAST_NAME_KEY) ?? "");
  const [formError, setFormError] = useState("");
  const [joinedCode, setJoinedCode] = useState<string | null>(null);
  const [playerName, setPlayerName] = useState("");

  const [state, setState] = useState<PlayerState | null>(null);
  const [endedSummary, setEndedSummary] = useState<{
    rank: number;
    totalScore: number;
    correctCount: number;
    totalQuestions: number;
    totalPlayers: number;
    isPollOnly?: boolean;
  } | null>(null);
  const [connStatus, setConnStatus] = useState<"idle" | "connecting" | "connected" | "reconnecting">("idle");
  const [kickedMsg, setKickedMsg] = useState("");
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [textInput, setTextInput] = useState("");

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const unmountedRef = useRef(false);

  useEffect(() => {
    if (routeCode) {
      setCodeInput(normalizeRoomCode(routeCode));
    }
  }, [routeCode]);

  const send = useCallback((msg: ClientToServerMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, []);

  useEffect(() => {
    if (!joinedCode || !playerName) return;
    unmountedRef.current = false;
    const playerId = getOrCreatePlayerId();

    const connect = () => {
      if (unmountedRef.current) return;
      setConnStatus((prev) => (prev === "idle" ? "connecting" : "reconnecting"));
      const ws = new WebSocket(getRoomWsUrl(joinedCode));
      wsRef.current = ws;

      ws.onopen = () => {
        if (unmountedRef.current) {
          ws.close();
          return;
        }
        setConnStatus("connected");
        setFormError("");
        ws.send(
          JSON.stringify({
            type: "PLAYER_JOIN",
            playerId,
            name: playerName,
          } satisfies ClientToServerMessage)
        );
      };

      ws.onmessage = (event) => {
        const msg = JSON.parse(String(event.data)) as ServerToClientMessage;
        switch (msg.type) {
          case "PLAYER_STATE":
            setClockOffsetMs(msg.state.serverTime - Date.now());
            setState(msg.state);
            if (msg.state.phase === "ended") {
              setEndedSummary({
                rank: msg.state.rank,
                totalScore: msg.state.score,
                correctCount: msg.state.correctCount,
                totalQuestions: msg.state.totalQuestions,
                totalPlayers: msg.state.totalPlayers,
                isPollOnly: msg.state.isPollOnly,
              });
            }
            break;
          case "QUESTION_STARTED":
            setClockOffsetMs(msg.serverTime - Date.now());
            setTextInput("");
            setState((prev) =>
              prev
                ? {
                    ...prev,
                    phase: "question",
                    questionIndex: msg.questionIndex,
                    totalQuestions: msg.totalQuestions,
                    currentQuestion: msg.question,
                    startedAt: msg.startedAt,
                    endTime: msg.endTime,
                    lockedOption: null,
                    lockedText: null,
                    lastReveal: null,
                  }
                : prev
            );
            break;
          case "ANSWER_LOCKED":
            setState((prev) =>
              prev && prev.currentQuestion?.id === msg.questionId
                ? { ...prev, lockedOption: msg.optionIndex, lockedText: msg.text ?? null }
                : prev
            );
            break;
          case "PLAYER_REVEAL": {
            const reveal: PlayerReveal = msg.reveal;
            if (typeof navigator !== "undefined" && "vibrate" in navigator) {
              try {
                navigator.vibrate(reveal.isCorrect ? [40, 30, 60] : [140]);
              } catch {
                // ignore
              }
            }
            setState((prev) =>
              prev
                ? {
                    ...prev,
                    phase: "reveal",
                    score: reveal.totalScore,
                    rank: reveal.rank,
                    totalPlayers: reveal.totalPlayers,
                    streak: reveal.streak,
                    lastReveal: reveal,
                    correctCount: reveal.isCorrect ? prev.correctCount + 1 : prev.correctCount,
                  }
                : prev
            );
            break;
          }
          case "LEADERBOARD":
            setState((prev) => (prev ? { ...prev, phase: "leaderboard" } : prev));
            break;
          case "PLAYER_ENDED":
            setEndedSummary({
              rank: msg.rank,
              totalScore: msg.totalScore,
              correctCount: msg.correctCount,
              totalQuestions: msg.totalQuestions,
              totalPlayers: msg.totalPlayers,
              isPollOnly: msg.isPollOnly,
            });
            setState((prev) => (prev ? { ...prev, phase: "ended", score: msg.totalScore, rank: msg.rank } : prev));
            break;
          case "KICKED":
            setKickedMsg(msg.reason || "You were removed by the host.");
            unmountedRef.current = true;
            ws.close();
            break;
          case "ERROR":
            setFormError(msg.message);
            if (!state) {
              setJoinedCode(null);
            }
            break;
          default:
            break;
        }
      };

      ws.onclose = () => {
        if (unmountedRef.current) return;
        setConnStatus("reconnecting");
        reconnectTimerRef.current = window.setTimeout(connect, 1400);
      };

      ws.onerror = () => {
        // handled by onclose
      };
    };

    connect();

    return () => {
      unmountedRef.current = true;
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      wsRef.current?.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [joinedCode, playerName]);

  const countdown = useCountdown(
    state?.startedAt ?? null,
    state?.endTime ?? null,
    clockOffsetMs,
    state?.phase === "question"
  );

  const handleJoin = (e: FormEvent) => {
    e.preventDefault();
    const cleanCode = normalizeRoomCode(codeInput);
    if (cleanCode.length !== 6) {
      setFormError("Please enter the 6-digit room code.");
      return;
    }
    if (!isValidPlayerName(nameInput)) {
      setFormError("Please enter your name (2–24 characters).");
      return;
    }
    const cleanName = sanitizePlayerName(nameInput);
    localStorage.setItem(LAST_NAME_KEY, cleanName);
    setFormError("");
    setKickedMsg("");
    setPlayerName(cleanName);
    setJoinedCode(cleanCode);
    if (routeCode !== cleanCode) {
      navigate(`/play/${cleanCode}`, { replace: true });
    }
  };

  const handleAnswer = (optionIndex: number) => {
    if (!state || state.phase !== "question" || !state.currentQuestion || state.lockedOption !== null) {
      return;
    }
    setState((prev) => (prev ? { ...prev, lockedOption: optionIndex } : prev));
    send({
      type: "SUBMIT_ANSWER",
      questionId: state.currentQuestion.id,
      optionIndex,
    });
  };

  const handleResetToJoin = () => {
    unmountedRef.current = true;
    wsRef.current?.close();
    wsRef.current = null;
    setState(null);
    setEndedSummary(null);
    setJoinedCode(null);
    setCodeInput("");
    setKickedMsg("");
    setFormError("");
    setConnStatus("idle");
    navigate("/play", { replace: true });
  };

  if (kickedMsg) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
        <div className="w-full max-w-sm rounded-3xl border border-slate-200 bg-white p-7 text-center shadow-sm">
          <XCircle className="mx-auto mb-3 h-12 w-12 text-rose-500" />
          <h1 className="mb-2 text-xl font-bold text-slate-900">Disconnected</h1>
          <p className="mb-6 text-sm text-slate-500">{kickedMsg}</p>
          <button
            onClick={handleResetToJoin}
            className="w-full cursor-pointer rounded-2xl bg-indigo-600 py-3 font-bold text-white"
          >
            Back to Join
          </button>
        </div>
      </div>
    );
  }

  if (!joinedCode || (!state && connStatus === "idle")) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 p-4">
        <div className="w-full max-w-sm">
          <div className="mb-6 flex items-center justify-center gap-2.5">
            <img
              src="/logo.png"
              alt="jkquiz.com logo"
              className="h-12 w-12 rounded-xl bg-white object-contain p-0.5 shadow-sm ring-1 ring-slate-200/80"
            />
            <span className="text-xl font-extrabold text-slate-900">jkquiz.com</span>
          </div>

          <form
            onSubmit={handleJoin}
            className="space-y-4 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm"
          >
            <div>
              <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500">
                Room Code
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={codeInput}
                onChange={(e) => {
                  setCodeInput(normalizeRoomCode(e.target.value));
                  if (formError) setFormError("");
                }}
                placeholder="123456"
                className="w-full rounded-2xl border border-slate-300 bg-slate-50 px-4 py-3.5 text-center font-mono text-2xl font-black tracking-[0.28em] text-slate-900 placeholder:text-slate-300 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-indigo-100"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500">
                Your Name *
              </label>
              <input
                type="text"
                maxLength={24}
                required
                value={nameInput}
                onChange={(e) => {
                  setNameInput(e.target.value);
                  if (formError) setFormError("");
                }}
                placeholder="Enter your name"
                autoFocus={codeInput.length === 6}
                className="w-full rounded-2xl border border-slate-300 bg-slate-50 px-4 py-3.5 text-center text-lg font-bold text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-indigo-100"
              />
            </div>

            {formError && (
              <div className="rounded-xl bg-rose-50 px-3 py-2 text-center text-xs font-semibold text-rose-600">
                {formError}
              </div>
            )}

            <button
              type="submit"
              className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-emerald-600 py-4 text-base font-bold text-white shadow-sm transition hover:bg-emerald-700 active:scale-[0.98]"
            >
              Join Quiz
              <ArrowRight className="h-5 w-5" />
            </button>
          </form>
        </div>
      </div>
    );
  }

  if (!state) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-slate-50 p-4 text-slate-600">
        <Loader2 className="h-8 w-8 animate-spin text-indigo-600" />
        <p className="text-sm font-semibold">Joining room {joinedCode}...</p>
      </div>
    );
  }

  const reveal = state.lastReveal;
  const currentQ = state.currentQuestion;
  const isPollQuestion = Boolean(currentQ && isPollQuestionType(currentQ.type));
  const isWordCloudQ = currentQ?.type === "word_cloud";
  const isOpenTextQ = currentQ?.type === "open_text";
  const isRatingQ = currentQ?.type === "rating";
  const isTFQ = Boolean(currentQ && isTrueFalseQuestion(currentQ));
  const ratingScale = currentQ ? getRatingScaleMax(currentQ) : 5;
  const isPollReveal = Boolean(
    reveal && (isPollQuestionType(reveal.questionType) || isPollQuestion)
  );
  const isLocked =
    state.phase === "question" &&
    (state.lockedOption !== null || Boolean(state.lockedText));

  const handleTextSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!state || state.phase !== "question" || !state.currentQuestion || isLocked) return;
    const maxLen = state.currentQuestion.type === "word_cloud" ? 25 : 200;
    const cleaned = textInput.trim().replace(/\s+/g, " ").slice(0, maxLen);
    if (!cleaned) return;
    setState((prev) => (prev ? { ...prev, lockedOption: -1, lockedText: cleaned } : prev));
    send({
      type: "SUBMIT_TEXT",
      questionId: state.currentQuestion.id,
      text: cleaned,
    });
  };
  const showReactionsBar =
    state.phase === "lobby" ||
    state.phase === "reveal" ||
    state.phase === "leaderboard" ||
    state.phase === "ended";

  const handleSendReaction = (emoji: ReactionEmoji) => {
    if (typeof navigator !== "undefined" && "vibrate" in navigator) {
      try {
        navigator.vibrate(15);
      } catch {
        // ignore
      }
    }
    send({ type: "SEND_REACTION", emoji });
  };

  return (
    <div className="flex min-h-dvh flex-col bg-slate-50">
      <header className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-2.5">
        <div className="min-w-0">
          <div className="truncate text-sm font-bold text-slate-900">{state.name}</div>
          <div className="text-[11px] font-medium text-slate-500">
            Room <span className="font-mono font-bold text-indigo-600">{state.code}</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {connStatus === "reconnecting" && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-700">
              <WifiOff className="h-3 w-3" />
              Reconnecting
            </span>
          )}
          <div className="rounded-full bg-slate-100 px-3 py-1 text-xs font-extrabold text-slate-900">
            {state.score.toLocaleString()} pts
          </div>
        </div>
      </header>

      <main className="flex flex-1 flex-col p-4">
        {state.phase === "lobby" && (
          <div className="flex flex-1 flex-col items-center justify-center text-center">
            <div className="animate-float-slow mb-5 flex h-20 w-20 items-center justify-center rounded-3xl bg-emerald-100 text-emerald-600">
              <CheckCircle2 className="h-10 w-10" />
            </div>
            <h1 className="text-3xl font-extrabold text-slate-900">You&apos;re in!</h1>
            <p className="mt-2 max-w-xs text-sm text-slate-500">
              Please wait for the host to start the quiz.
            </p>
            <div className="mt-6 rounded-2xl border border-slate-200 bg-white px-5 py-3 text-xs font-semibold text-slate-700 shadow-sm">
              {state.quizTitle}
            </div>
          </div>
        )}

        {state.phase === "question" && state.currentQuestion && (
          <div className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-between gap-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-slate-500">
                <span>
                  Question {state.questionIndex + 1} of {state.totalQuestions}
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-sm font-black ${
                    countdown.remainingSec <= 5
                      ? "bg-rose-100 text-rose-700"
                      : "bg-indigo-100 text-indigo-700"
                  }`}
                >
                  <Clock className="h-3.5 w-3.5" />
                  {countdown.remainingSec}s
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className={`h-full rounded-full transition-all duration-100 ease-linear ${
                    countdown.remainingSec <= 5 ? "bg-rose-500" : "bg-indigo-600"
                  }`}
                  style={{ width: `${countdown.progressPct}%` }}
                />
              </div>
            </div>

            {isLocked ? (
              <div
                className={`animate-pop-in flex flex-1 flex-col items-center justify-center rounded-3xl border bg-white p-8 text-center shadow-sm ${
                  isPollQuestion ? "border-teal-200" : "border-indigo-200"
                }`}
              >
                <div
                  className={`mb-4 flex h-16 w-16 items-center justify-center rounded-2xl ${
                    isPollQuestion ? "bg-teal-50 text-teal-600" : "bg-indigo-50 text-indigo-600"
                  }`}
                >
                  <Lock className="h-8 w-8" />
                </div>
                <h2 className="text-2xl font-extrabold text-slate-900">
                  {isPollQuestion ? "Response Submitted!" : "Answer Saved"}
                </h2>
                <p className="mt-2 text-sm text-slate-600">
                  {state.lockedText ? (
                    <>
                      You submitted{" "}
                      <span className="font-bold text-teal-600">&ldquo;{state.lockedText}&rdquo;</span>
                    </>
                  ) : isRatingQ && state.lockedOption !== null ? (
                    <>
                      You rated{" "}
                      <span className="font-bold text-amber-600">
                        {state.lockedOption + 1} / {ratingScale}
                      </span>
                    </>
                  ) : isTFQ && state.lockedOption !== null ? (
                    <>
                      You selected{" "}
                      <span
                        className={`font-bold ${
                          state.lockedOption === 0 ? "text-emerald-600" : "text-rose-600"
                        }`}
                      >
                        {state.lockedOption === 0 ? "True" : "False"}
                      </span>
                    </>
                  ) : (
                    <>
                      {isPollQuestion ? "You voted for " : "You selected "}
                      <span
                        className={`font-bold ${
                          isPollQuestion ? "text-teal-600" : "text-indigo-600"
                        }`}
                      >
                        Option {OPTION_STYLES[state.lockedOption ?? 0]?.label}
                      </span>
                    </>
                  )}
                </p>
                <p className="mt-4 text-xs font-medium text-slate-500">
                  {isPollQuestion
                    ? `Results show when timer ends (${countdown.remainingSec}s)`
                    : `Result shows when timer ends (${countdown.remainingSec}s)`}
                </p>
              </div>
            ) : (
              <>
                <div className="rounded-2xl border border-slate-200 bg-white p-5 text-center shadow-sm">
                  {isPollQuestion && (
                    <div className="mb-2 inline-flex rounded-full bg-teal-50 px-3 py-0.5 text-[11px] font-bold uppercase tracking-wider text-teal-700">
                      {isWordCloudQ
                        ? "Word Cloud • Anonymous"
                        : isOpenTextQ
                          ? "Open Text • Anonymous"
                          : isRatingQ
                            ? `Rating 1–${ratingScale} • Anonymous`
                            : "Live Poll • No right answer"}
                    </div>
                  )}
                  <h2 className="text-lg font-bold leading-snug text-slate-900 sm:text-xl">
                    {state.currentQuestion.prompt}
                  </h2>
                </div>

                {isWordCloudQ || isOpenTextQ ? (
                  <form onSubmit={handleTextSubmit} className="flex flex-1 flex-col justify-center gap-3">
                    {isWordCloudQ ? (
                      <input
                        type="text"
                        maxLength={25}
                        required
                        autoFocus
                        value={textInput}
                        onChange={(e) => setTextInput(e.target.value)}
                        placeholder="Type 1–2 words..."
                        className="w-full rounded-2xl border-2 border-violet-300 bg-white px-4 py-4 text-center text-xl font-bold text-slate-900 placeholder:text-slate-400 focus:border-violet-500 focus:outline-none focus:ring-4 focus:ring-violet-100"
                      />
                    ) : (
                      <textarea
                        rows={4}
                        maxLength={200}
                        required
                        autoFocus
                        value={textInput}
                        onChange={(e) => setTextInput(e.target.value)}
                        placeholder="Type your response..."
                        className="w-full resize-none rounded-2xl border-2 border-sky-300 bg-white px-4 py-3.5 text-base font-medium text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none focus:ring-4 focus:ring-sky-100"
                      />
                    )}
                    <div className="text-right text-xs font-medium text-slate-400">
                      {textInput.length} / {isWordCloudQ ? 25 : 200}
                    </div>
                    <button
                      type="submit"
                      disabled={!textInput.trim()}
                      className="w-full cursor-pointer rounded-2xl bg-teal-600 py-4 text-base font-extrabold text-white shadow-sm transition hover:bg-teal-700 active:scale-[0.98] disabled:opacity-50"
                    >
                      Submit
                    </button>
                  </form>
                ) : isRatingQ ? (
                  <div
                    className={`grid flex-1 content-center gap-3 ${
                      ratingScale === 5 ? "grid-cols-5" : "grid-cols-5"
                    }`}
                  >
                    {Array.from({ length: ratingScale }, (_, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => handleAnswer(idx)}
                        className="flex h-16 cursor-pointer items-center justify-center rounded-2xl border-2 border-amber-200 bg-white text-2xl font-black text-slate-900 shadow-sm transition hover:border-amber-400 hover:bg-amber-50 active:scale-95"
                      >
                        {idx + 1}
                      </button>
                    ))}
                  </div>
                ) : isTFQ ? (
                  <div className="grid flex-1 grid-cols-1 gap-4 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => handleAnswer(0)}
                      className="flex min-h-[120px] cursor-pointer flex-col items-center justify-center rounded-3xl bg-gradient-to-br from-emerald-500 to-teal-500 p-6 text-white shadow-lg transition hover:from-emerald-600 hover:to-teal-600 active:scale-[0.97]"
                    >
                      <span className="text-4xl font-black">✓</span>
                      <span className="mt-1 text-2xl font-black">True</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAnswer(1)}
                      className="flex min-h-[120px] cursor-pointer flex-col items-center justify-center rounded-3xl bg-gradient-to-br from-rose-500 to-red-500 p-6 text-white shadow-lg transition hover:from-rose-600 hover:to-red-600 active:scale-[0.97]"
                    >
                      <span className="text-4xl font-black">✗</span>
                      <span className="mt-1 text-2xl font-black">False</span>
                    </button>
                  </div>
                ) : (
                <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-2">
                  {state.currentQuestion.options.map((opt, idx) => {
                    const style = OPTION_STYLES[idx] ?? OPTION_STYLES[0];
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => handleAnswer(idx)}
                        className={`flex min-h-[76px] cursor-pointer items-center gap-3 rounded-2xl p-4 text-left shadow-sm transition active:scale-[0.97] ${style.bg}`}
                      >
                        <span
                          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-base font-black ${style.solidBadge}`}
                        >
                          {style.label}
                        </span>
                        <span className="text-base font-bold leading-tight sm:text-lg">{opt}</span>
                      </button>
                    );
                  })}
                </div>
                )}
              </>
            )}
          </div>
        )}

        {state.phase === "reveal" && reveal && isPollReveal && (
          <div className="animate-pop-in mx-auto flex w-full max-w-lg flex-1 flex-col items-center justify-center rounded-3xl bg-teal-600 p-7 text-center text-white shadow-lg">
            <CheckCircle2 className="mb-3 h-16 w-16" />
            <h1 className="text-3xl font-black tracking-tight">
              {reveal.selectedOption === null && !reveal.submittedText
                ? "Voting Closed"
                : "Thanks for Responding!"}
            </h1>
            {reveal.submittedText ? (
              <p className="mt-2 text-sm font-semibold text-teal-50">
                You submitted: &ldquo;{reveal.submittedText}&rdquo;
              </p>
            ) : reveal.questionType === "rating" && reveal.selectedOption !== null ? (
              <p className="mt-2 text-sm font-semibold text-teal-50">
                You rated {reveal.selectedOption + 1} / {ratingScale}
                {reveal.averageRating !== undefined
                  ? ` • Average: ${reveal.averageRating.toFixed(1)}`
                  : ""}
              </p>
            ) : reveal.selectedOption !== null && reveal.selectedOption >= 0 ? (
              <p className="mt-2 text-sm font-semibold text-teal-50">
                Your response has been recorded (Option {OPTION_STYLES[reveal.selectedOption]?.label})
              </p>
            ) : null}
            {reveal.questionType === "poll" && reveal.counts && state.currentQuestion && (
              <div className="mt-6 w-full space-y-2.5 text-left">
                {state.currentQuestion.options.map((opt, idx) => {
                  const count = reveal.counts?.[idx] ?? 0;
                  const total = reveal.totalAnswered ?? 0;
                  const pct = total > 0 ? Math.round((count / total) * 100) : 0;
                  const picked = reveal.selectedOption === idx;
                  return (
                    <div
                      key={idx}
                      className={`rounded-xl p-2.5 ${picked ? "bg-white/25 ring-2 ring-white/60" : "bg-black/15"}`}
                    >
                      <div className="mb-1 flex items-center justify-between gap-2 text-xs font-bold">
                        <span className="truncate">
                          {OPTION_STYLES[idx]?.label}: {opt}
                        </span>
                        <span className="shrink-0">{pct}%</span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-black/20">
                        <div
                          className="h-full rounded-full bg-white transition-all duration-500"
                          style={{ width: `${Math.max(count > 0 ? 4 : 0, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {state.phase === "reveal" && reveal && !isPollReveal && (
          <div
            className={`animate-pop-in mx-auto flex w-full max-w-lg flex-1 flex-col items-center justify-center rounded-3xl p-8 text-center shadow-lg ${
              reveal.isCorrect
                ? "bg-emerald-500 text-white"
                : "bg-rose-500 text-white"
            }`}
          >
            {reveal.isCorrect ? (
              <CheckCircle2 className="mb-3 h-20 w-20" />
            ) : (
              <XCircle className="mb-3 h-20 w-20" />
            )}

            <h1 className="text-4xl font-black tracking-tight">
              {reveal.isCorrect ? "Correct!" : reveal.selectedOption === null ? "Time's Up" : "Wrong"}
            </h1>

            <div className="mt-3 rounded-2xl bg-black/15 px-6 py-2.5 text-xl font-black">
              {reveal.isCorrect ? `+${reveal.pointsEarned} pts` : "+0 pts"}
            </div>

            {!reveal.isCorrect && (
              <div className="mt-4 rounded-xl bg-black/15 px-4 py-2 text-sm font-semibold">
                Correct answer:{" "}
                <span className="font-black">Option {OPTION_STYLES[reveal.correctOption]?.label}</span>
              </div>
            )}

            {reveal.streak >= 2 && (
              <div className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-amber-300 px-3.5 py-1 text-xs font-black text-slate-900">
                <Flame className="h-4 w-4" />
                {reveal.streak} in a row
              </div>
            )}

            <div className="mt-8 grid w-full grid-cols-2 gap-3">
              <div className="rounded-2xl bg-black/15 p-3.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-white/85">Rank</div>
                <div className="text-2xl font-black">#{reveal.rank}</div>
              </div>
              <div className="rounded-2xl bg-black/15 p-3.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-white/85">Score</div>
                <div className="text-2xl font-black">{reveal.totalScore.toLocaleString()}</div>
              </div>
            </div>
          </div>
        )}

        {state.phase === "leaderboard" && (
          <div className="mx-auto flex w-full max-w-lg flex-1 flex-col items-center justify-center text-center">
            <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-100 text-amber-600">
              <Trophy className="h-8 w-8" />
            </div>
            <h2 className="text-2xl font-extrabold text-slate-900">You&apos;re in #{state.rank} place</h2>
            <p className="mt-1 text-sm text-slate-500">
              {state.score.toLocaleString()} pts
            </p>
            <p className="mt-6 text-xs font-semibold text-indigo-600">Next question starting soon...</p>
          </div>
        )}

        {state.phase === "ended" && endedSummary && endedSummary.isPollOnly && (
          <div className="animate-pop-in mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center text-center">
            <div className="mb-4 flex h-20 w-20 items-center justify-center rounded-3xl bg-teal-100 text-teal-600">
              <CheckCircle2 className="h-10 w-10" />
            </div>
            <div className="text-xs font-bold uppercase tracking-widest text-teal-600">
              Poll Complete
            </div>
            <h1 className="mt-1 text-3xl font-black text-slate-900">Thanks for Participating!</h1>
            <p className="mt-2 max-w-xs text-sm text-slate-500">
              All votes are anonymous. Check the presenter&apos;s screen for the final poll results.
            </p>
            <button
              onClick={handleResetToJoin}
              className="mt-8 w-full cursor-pointer rounded-2xl bg-indigo-600 py-3.5 text-sm font-bold text-white shadow-sm hover:bg-indigo-700"
            >
              Join Another Session
            </button>
          </div>
        )}

        {state.phase === "ended" && endedSummary && !endedSummary.isPollOnly && (
          <div className="animate-pop-in mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center text-center">
            <div className="mb-4 flex h-20 w-20 items-center justify-center rounded-3xl bg-amber-100 text-amber-600">
              <Trophy className="h-10 w-10" />
            </div>
            <div className="text-xs font-bold uppercase tracking-widest text-amber-600">Quiz Complete</div>
            <h1 className="mt-1 text-4xl font-black text-slate-900">#{endedSummary.rank}</h1>
            <p className="mt-1 text-sm text-slate-500">out of {endedSummary.totalPlayers} players</p>

            <div className="mt-6 grid w-full grid-cols-2 gap-3">
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="text-xs text-slate-500">Final Score</div>
                <div className="mt-1 text-2xl font-black text-slate-900">
                  {endedSummary.totalScore.toLocaleString()}
                </div>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="text-xs text-slate-500">Correct</div>
                <div className="mt-1 text-2xl font-black text-emerald-600">
                  {endedSummary.correctCount} / {endedSummary.totalQuestions}
                </div>
              </div>
            </div>

            <button
              onClick={handleResetToJoin}
              className="mt-8 w-full cursor-pointer rounded-2xl bg-indigo-600 py-3.5 text-sm font-bold text-white shadow-sm hover:bg-indigo-700"
            >
              Join Another Quiz
            </button>
          </div>
        )}
      </main>

      {showReactionsBar && (
        <div className="sticky bottom-0 border-t border-slate-200 bg-white/95 px-3 py-2.5 backdrop-blur-sm">
          <div className="mx-auto flex max-w-sm items-center justify-between gap-1.5">
            {REACTION_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => handleSendReaction(emoji)}
                className="flex h-11 flex-1 cursor-pointer items-center justify-center rounded-2xl bg-slate-100 text-2xl transition hover:bg-slate-200 active:scale-90"
                aria-label={`Send ${emoji} reaction`}
              >
                {emoji}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

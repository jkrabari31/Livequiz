import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import {
  Users,
  Play,
  Copy,
  Check,
  Eye,
  EyeOff,
  Trophy,
  ArrowRight,
  Home,
  X,
  CheckCircle2,
  Loader2,
  StopCircle,
  Wifi,
  WifiOff,
  BarChart3,
  Volume2,
  VolumeX,
  Download,
  Maximize2,
  Minimize2,
} from "lucide-react";
import {
  getRatingScaleMax,
  isPollQuestionType,
  isTrueFalseQuestion,
  type ClientToServerMessage,
  type HostState,
  type LeaderboardEntry,
  type PollSummary,
  type ServerToClientMessage,
} from "@panquiz/shared";
import { downloadPollResultsCsv, downloadStandingsCsv, getRoomWsUrl } from "../lib/api";
import { getHostToken, OPTION_STYLES } from "../lib/constants";
import { quizAudio } from "../lib/audio";
import { FinalPodium } from "../components/FinalPodium";
import { LivePollChart } from "../components/LivePollChart";
import { WordCloudView } from "../components/WordCloudView";
import { OpenTextWall } from "../components/OpenTextWall";
import { RatingChart } from "../components/RatingChart";
import { useCountdown } from "../hooks/useCountdown";

export function HostPage() {
  const { code = "" } = useParams<{ code: string }>();
  const navigate = useNavigate();

  const [state, setState] = useState<HostState | null>(null);
  const [status, setStatus] = useState<"connecting" | "connected" | "disconnected" | "error">("connecting");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [soundMuted, setSoundMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [reactions, setReactions] = useState<{ id: string; emoji: string; rightPct: number }[]>([]);
  const lastTickRef = useRef<number | null>(null);
  const prevPhaseRef = useRef<string | null>(null);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // ignore unsupported fullscreen errors
    }
  };

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const unmountedRef = useRef(false);

  const send = useCallback((msg: ClientToServerMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, []);

  useEffect(() => {
    unmountedRef.current = false;
    const hostToken = getHostToken(code);
    if (!hostToken) {
      setStatus("error");
      setError("Host session not found. Please start the quiz from your dashboard.");
      return;
    }

    const connect = () => {
      if (unmountedRef.current) return;
      setStatus("connecting");
      const ws = new WebSocket(getRoomWsUrl(code));
      wsRef.current = ws;

      ws.onopen = () => {
        if (unmountedRef.current) {
          ws.close();
          return;
        }
        setStatus("connected");
        setError("");
        ws.send(JSON.stringify({ type: "HOST_AUTH", hostToken } satisfies ClientToServerMessage));
      };

      ws.onmessage = (event) => {
        const msg = JSON.parse(String(event.data)) as ServerToClientMessage;
        switch (msg.type) {
          case "HOST_STATE":
            setClockOffsetMs(msg.state.serverTime - Date.now());
            setState(msg.state);
            break;
          case "PLAYERS_UPDATED":
            setState((prev) =>
              prev ? { ...prev, players: msg.players, connectedCount: msg.connectedCount } : prev
            );
            break;
          case "HOST_QUESTION_STARTED":
            setClockOffsetMs(msg.serverTime - Date.now());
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
                    answeredCount: 0,
                    liveCounts: prev.showLiveBars ? msg.question.options.map(() => 0) : null,
                    liveWords: prev.showLiveBars && msg.question.type === "word_cloud" ? [] : null,
                    liveTexts: prev.showLiveBars && msg.question.type === "open_text" ? [] : null,
                    reveal: null,
                  }
                : prev
            );
            break;
          case "PROGRESS":
            setState((prev) =>
              prev
                ? {
                    ...prev,
                    answeredCount: msg.answeredCount,
                    connectedCount: msg.connectedCount,
                    liveCounts: msg.liveCounts,
                    liveWords: msg.liveWords ?? prev.liveWords,
                    liveTexts: msg.liveTexts ?? prev.liveTexts,
                  }
                : prev
            );
            break;
          case "HOST_REVEAL":
            setState((prev) =>
              prev
                ? {
                    ...prev,
                    phase: "reveal",
                    reveal: msg.reveal,
                    leaderboard: msg.leaderboard,
                    answeredCount: msg.reveal.totalAnswered,
                  }
                : prev
            );
            break;
          case "LEADERBOARD":
            setState((prev) =>
              prev
                ? {
                    ...prev,
                    phase: "leaderboard",
                    leaderboard: msg.leaderboard,
                  }
                : prev
            );
            break;
          case "QUIZ_ENDED":
            setState((prev) =>
              prev
                ? {
                    ...prev,
                    phase: "ended",
                    finalStandings: msg.finalStandings,
                    sessionId: msg.sessionId,
                    isPollOnly: msg.isPollOnly ?? prev.isPollOnly,
                    pollSummaries: msg.pollSummaries ?? prev.pollSummaries,
                  }
                : prev
            );
            break;
          case "EMOJI_REACTION": {
            const rightPct = 4 + Math.random() * 20;
            const entry = { id: msg.id, emoji: msg.emoji, rightPct };
            setReactions((prev) => [...prev.slice(-23), entry]);
            window.setTimeout(() => {
              setReactions((prev) => prev.filter((r) => r.id !== msg.id));
            }, 2300);
            break;
          }
          case "ERROR":
            setError(msg.message);
            break;
          default:
            break;
        }
      };

      ws.onclose = () => {
        if (unmountedRef.current) return;
        setStatus("disconnected");
        reconnectTimerRef.current = window.setTimeout(connect, 1500);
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
  }, [code]);

  const joinUrl = useMemo(() => `${window.location.origin}/play/${code}`, [code]);
  const countdown = useCountdown(
    state?.startedAt ?? null,
    state?.endTime ?? null,
    clockOffsetMs,
    state?.phase === "question"
  );

  // Clean up audio on unmount
  useEffect(() => {
    return () => {
      quizAudio.stopAll();
    };
  }, []);

  // Lobby music, question suspense music (presenter only), & reveal chime
  useEffect(() => {
    const phase = state?.phase;
    if (!phase) return;

    if (phase === "lobby" && !soundMuted) {
      quizAudio.startLobbyMusic();
    } else {
      quizAudio.stopLobbyMusic();
    }

    if (phase === "question" && !soundMuted) {
      quizAudio.startQuestionSuspense();
    } else {
      quizAudio.stopQuestionSuspense();
    }

    if (prevPhaseRef.current === "question" && phase === "reveal" && !soundMuted) {
      quizAudio.playRevealChime();
    }
    prevPhaseRef.current = phase;
  }, [state?.phase, soundMuted]);

  // Countdown tick during last 5 seconds of each question
  useEffect(() => {
    if (state?.phase !== "question" || soundMuted) {
      lastTickRef.current = null;
      return;
    }
    if (countdown.remainingSec > 0 && countdown.remainingSec <= 5) {
      if (lastTickRef.current !== countdown.remainingSec) {
        lastTickRef.current = countdown.remainingSec;
        quizAudio.playTick(countdown.remainingSec <= 2);
      }
    }
  }, [state?.phase, countdown.remainingSec, soundMuted]);

  const toggleSound = () => {
    const nextMuted = !soundMuted;
    setSoundMuted(nextMuted);
    quizAudio.setMuted(nextMuted);
    if (!nextMuted) {
      quizAudio.unlock();
      if (state?.phase === "lobby") {
        quizAudio.startLobbyMusic();
      } else if (state?.phase === "question") {
        quizAudio.startQuestionSuspense();
      }
    }
  };

  const copyJoinLink = async () => {
    try {
      await navigator.clipboard.writeText(joinUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  if (status === "error") {
    return (
      <div className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center bg-slate-50 px-4 text-center">
        <div className="rounded-3xl border border-slate-200 bg-white p-8 shadow-sm">
          <h1 className="mb-2 text-xl font-bold text-slate-900">Unable to Open Room</h1>
          <p className="mb-6 text-sm text-slate-500">{error}</p>
          <button
            onClick={() => navigate("/")}
            className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            <Home className="h-4 w-4" />
            Back to Home
          </button>
        </div>
      </div>
    );
  }

  if (!state) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-600">
        <Loader2 className="mr-2.5 h-5 w-5 animate-spin text-indigo-600" />
        Opening room <span className="ml-1.5 font-mono font-bold text-slate-900">{code}</span>...
      </div>
    );
  }

  const isLastQuestion = state.questionIndex >= state.totalQuestions - 1;
  const totalPlayers = state.players.length;
  const answerPct =
    state.connectedCount > 0 ? Math.min(100, Math.round((state.answeredCount / state.connectedCount) * 100)) : 0;

  return (
    <div className="bg-app-gradient flex min-h-screen flex-col">
      {/* Top Control Bar */}
      <header className="sticky top-0 z-20 border-b border-indigo-200/60 bg-gradient-to-r from-indigo-100/90 via-sky-50/90 to-teal-100/90 shadow-xs backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              onClick={() => navigate("/")}
              className="cursor-pointer rounded-xl border border-white/80 bg-white/85 p-2 text-slate-600 shadow-xs transition hover:bg-white hover:text-slate-900"
              title="Back to home"
            >
              <Home className="h-4 w-4" />
            </button>
            <img
              src="/logo.png"
              alt="jkquiz.com logo"
              className="hidden h-9 w-9 shrink-0 rounded-lg bg-white/90 object-contain p-0.5 shadow-xs ring-1 ring-slate-200/80 sm:block"
            />
            <div className="min-w-0">
              <div className="truncate text-sm font-bold text-slate-900 sm:text-base">{state.quizTitle}</div>
              <div className="flex items-center gap-2 text-xs text-slate-600">
                <span className="rounded-md bg-white/80 px-1.5 py-0.5 font-mono font-bold text-indigo-700 ring-1 ring-indigo-200/70">
                  Code: {state.code}
                </span>
                {state.questionIndex >= 0 && state.phase !== "ended" && (
                  <>
                    <span>•</span>
                    <span className="font-semibold">
                      {state.isPollOnly ? "Poll" : "Question"} {state.questionIndex + 1} of{" "}
                      {state.totalQuestions}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              onClick={() => void toggleFullscreen()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-slate-200 bg-white/90 px-3 py-1.5 text-xs font-semibold text-slate-600 shadow-xs transition hover:bg-white hover:text-slate-900"
              title={isFullscreen ? "Exit full screen" : "Full screen mode"}
            >
              {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{isFullscreen ? "Exit" : "Full Screen"}</span>
            </button>
            <button
              onClick={toggleSound}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                soundMuted
                  ? "border-slate-200 bg-slate-100 text-slate-500 hover:text-slate-800"
                  : "border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100"
              }`}
              title={soundMuted ? "Unmute sound & music" : "Mute sound & music"}
            >
              {soundMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{soundMuted ? "Muted" : "Sound"}</span>
            </button>
            <div className="flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800">
              <Users className="h-3.5 w-3.5 text-emerald-600" />
              <span>{state.connectedCount}</span>
              <span className="hidden font-medium text-slate-500 sm:inline">joined</span>
            </div>
            <div
              className={`flex items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-semibold ${
                status === "connected"
                  ? "bg-emerald-50 text-emerald-700"
                  : "bg-amber-50 text-amber-700"
              }`}
              title={status === "connected" ? "Connected" : "Reconnecting"}
            >
              {status === "connected" ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col px-4 py-6 sm:px-6 sm:py-8">
        {/* ---------- LOBBY ---------- */}
        {state.phase === "lobby" && (
          <div className="grid flex-1 gap-6 lg:grid-cols-12">
            {/* Join Info + QR (Option 1: frosted glass + accent top strip) */}
            <div className="overflow-hidden rounded-3xl border border-white/90 bg-white/85 shadow-xl shadow-indigo-100/60 backdrop-blur-md lg:col-span-5">
              <div
                className={`h-2 w-full bg-gradient-to-r ${
                  state.isPollOnly
                    ? "from-teal-500 via-cyan-500 to-sky-500"
                    : "from-indigo-500 via-violet-500 to-sky-500"
                }`}
              />
              <div className="flex h-full flex-col items-center justify-center p-8 text-center">
                <div className="mb-4 text-xs font-bold uppercase tracking-[0.16em] text-indigo-600">
                  Scan to join
                </div>
                <div className="mb-5 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
                  <QRCodeSVG value={joinUrl} size={210} level="M" />
                </div>

                <div className="mb-1 text-xs font-semibold uppercase tracking-widest text-slate-500">
                  Room Code
                </div>
                <div className="mb-4 font-mono text-5xl font-black tracking-[0.16em] text-slate-900 sm:text-6xl">
                  {state.code}
                </div>

                <button
                  onClick={() => void copyJoinLink()}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      Link copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy Join Link
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Player Roster + Start (Options 1, 2, 3, 5) */}
            <div className="flex flex-col overflow-hidden rounded-3xl border border-white/90 bg-white/85 shadow-xl shadow-indigo-100/60 backdrop-blur-md lg:col-span-7">
              <div
                className={`h-2 w-full bg-gradient-to-r ${
                  state.isPollOnly
                    ? "from-cyan-500 via-teal-500 to-emerald-500"
                    : "from-violet-500 via-indigo-500 to-teal-500"
                }`}
              />
              <div className="flex flex-1 flex-col p-6 sm:p-8">
                <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <div
                      className={`flex h-14 min-w-[56px] items-center justify-center rounded-2xl bg-gradient-to-br px-3 text-2xl font-black text-white shadow-md ${
                        state.isPollOnly
                          ? "from-teal-500 to-cyan-600 shadow-teal-200"
                          : "from-indigo-600 to-violet-600 shadow-indigo-200"
                      }`}
                    >
                      {totalPlayers}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="text-xl font-extrabold text-slate-900 sm:text-2xl">
                          {totalPlayers === 1 ? "Player Joined" : "Players Joined"}
                        </h2>
                        <span className="relative flex h-2.5 w-2.5">
                          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" />
                        </span>
                      </div>
                      <p className="text-sm text-slate-500">
                        {state.totalQuestions}{" "}
                        {state.isPollOnly
                          ? state.totalQuestions === 1
                            ? "poll"
                            : "polls"
                          : state.totalQuestions === 1
                            ? "question"
                            : "questions"}{" "}
                        ready
                      </p>
                    </div>
                  </div>

                  {/* Option 5: Highlighted Start Button with soft glow when players join */}
                  <button
                    onClick={() => {
                      quizAudio.unlock();
                      send({ type: "START_QUIZ" });
                    }}
                    disabled={state.totalQuestions === 0}
                    className={`inline-flex cursor-pointer items-center gap-2 rounded-2xl bg-gradient-to-r px-7 py-3.5 text-base font-extrabold text-white transition active:scale-[0.98] disabled:opacity-50 ${
                      state.isPollOnly
                        ? totalPlayers > 0
                          ? "from-teal-500 to-cyan-600 shadow-lg shadow-teal-300/60 hover:from-teal-600 hover:to-cyan-700"
                          : "from-teal-600 to-teal-600 shadow-sm hover:from-teal-700 hover:to-teal-700"
                        : totalPlayers > 0
                          ? "from-emerald-500 to-teal-600 shadow-lg shadow-emerald-300/60 hover:from-emerald-600 hover:to-teal-700"
                          : "from-emerald-600 to-emerald-600 shadow-sm hover:from-emerald-700 hover:to-emerald-700"
                    }`}
                  >
                    <Play className="h-5 w-5 fill-current" />
                    {state.isPollOnly ? "Start Poll" : "Start Quiz"}
                  </button>
                </div>

                {state.players.length === 0 ? (
                  /* Option 3: Inviting Empty State with floating logo */
                  <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border-2 border-dashed border-indigo-200/80 bg-gradient-to-b from-indigo-50/40 to-teal-50/30 px-4 py-16 text-center">
                    <img
                      src="/logo.png"
                      alt="jkquiz.com"
                      className="animate-float-slow mb-4 h-16 w-16 rounded-2xl bg-white object-contain p-1 shadow-md ring-1 ring-slate-200/80"
                    />
                    <p className="text-base font-bold text-slate-800">Waiting for participants...</p>
                    <p className="mt-1 text-sm text-slate-500">
                      Players will pop up here as soon as they join.
                    </p>
                  </div>
                ) : (
                  /* Option 2: Colorful Avatar Player Chips */
                  <div className="max-h-[420px] overflow-y-auto pr-1">
                    <div className="flex flex-wrap gap-2.5">
                      {state.players.map((p) => {
                        const avatarPalette = [
                          "bg-indigo-500 text-white",
                          "bg-teal-500 text-white",
                          "bg-rose-500 text-white",
                          "bg-amber-400 text-slate-900",
                          "bg-sky-500 text-white",
                          "bg-violet-500 text-white",
                        ];
                        let hash = 0;
                        for (let i = 0; i < p.id.length; i++) {
                          hash = (hash * 31 + p.id.charCodeAt(i)) | 0;
                        }
                        const avatarClass = avatarPalette[Math.abs(hash) % avatarPalette.length];
                        const initial = (p.name.trim().charAt(0) || "?").toUpperCase();

                        return (
                          <div
                            key={p.id}
                            className={`animate-pop-in inline-flex items-center gap-2 rounded-full border py-1.5 pl-1.5 pr-3 text-sm font-bold shadow-xs transition ${
                              p.connected
                                ? "border-white/90 bg-white text-slate-900 ring-1 ring-slate-200/70"
                                : "border-slate-200 bg-slate-100/80 text-slate-400"
                            }`}
                          >
                            <span
                              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-black shadow-xs ${
                                p.connected ? avatarClass : "bg-slate-300 text-slate-500"
                              }`}
                            >
                              {initial}
                            </span>
                            <span>{p.name}</span>
                            <button
                              onClick={() => send({ type: "KICK_PLAYER", playerId: p.id })}
                              className="ml-0.5 cursor-pointer text-slate-400 transition hover:text-rose-600"
                              title="Remove player"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ---------- ACTIVE QUESTION ---------- */}
        {state.phase === "question" && state.currentQuestion && (() => {
          const isPollQ = isPollQuestionType(state.currentQuestion.type);
          const isWordCloudQ = state.currentQuestion.type === "word_cloud";
          const isOpenTextQ = state.currentQuestion.type === "open_text";
          const isRatingQ = state.currentQuestion.type === "rating";
          const isTFQ = isTrueFalseQuestion(state.currentQuestion);
          const ratingScale = getRatingScaleMax(state.currentQuestion);
          const isCritical = countdown.remainingSec <= 5;
          const isWarning = countdown.remainingSec > 5 && countdown.remainingSec <= 10;
          const ringRadius = 31;
          const ringCirc = 2 * Math.PI * ringRadius;
          const ringOffset = ringCirc * (1 - Math.max(0, Math.min(1, countdown.progressPct / 100)));
          const ringColor = isCritical ? "#e11d48" : isWarning ? "#f59e0b" : isPollQ ? "#0d9488" : "#4f46e5";

          return (
          <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-between gap-6">
            {/* Top Presenter HUD: Circular Timer + Live Counter + Controls */}
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-white/80 bg-white/85 px-5 py-4 shadow-lg shadow-indigo-100/50 backdrop-blur-md">
              <div className="flex items-center gap-4">
                {/* Circular SVG Countdown Ring */}
                <div
                  className={`relative flex h-20 w-20 shrink-0 items-center justify-center ${
                    isCritical ? "animate-pulse" : ""
                  }`}
                >
                  <svg className="h-20 w-20 -rotate-90" viewBox="0 0 76 76" aria-hidden="true">
                    <circle
                      cx="38"
                      cy="38"
                      r={ringRadius}
                      fill="#ffffff"
                      stroke="#e2e8f0"
                      strokeWidth="6"
                    />
                    <circle
                      cx="38"
                      cy="38"
                      r={ringRadius}
                      fill="none"
                      stroke={ringColor}
                      strokeWidth="6"
                      strokeLinecap="round"
                      strokeDasharray={ringCirc}
                      strokeDashoffset={ringOffset}
                      className="transition-[stroke-dashoffset,stroke] duration-150 ease-linear"
                    />
                  </svg>
                  <span
                    className={`absolute text-2xl font-black tabular-nums ${
                      isCritical ? "text-rose-600" : isWarning ? "text-amber-600" : "text-slate-900"
                    }`}
                  >
                    {countdown.remainingSec}
                  </span>
                </div>

                {/* Live Participation Counter */}
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="relative flex h-2.5 w-2.5">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                      <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" />
                    </span>
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      {isPollQ ? "Live Votes" : "Live Responses"}
                    </span>
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl font-black tabular-nums text-slate-900 sm:text-3xl">
                      {state.answeredCount}
                    </span>
                    <span className="text-sm font-semibold text-slate-400">
                      / {Math.max(state.connectedCount, state.answeredCount)}{" "}
                      {isPollQ ? "voted" : "answered"}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-extrabold ${
                        isPollQ ? "bg-teal-50 text-teal-700" : "bg-emerald-50 text-emerald-700"
                      }`}
                    >
                      {answerPct}%
                    </span>
                  </div>
                  <div className="h-2 w-40 overflow-hidden rounded-full bg-slate-200/80 sm:w-52">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ease-out ${
                        isPollQ ? "bg-teal-500" : "bg-emerald-500"
                      }`}
                      style={{ width: `${answerPct}%` }}
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => send({ type: "SET_LIVE_BARS", enabled: !state.showLiveBars })}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50"
                >
                  {state.showLiveBars ? (
                    <>
                      <Eye className="h-4 w-4 text-emerald-600" />
                      Hide Live Bars
                    </>
                  ) : (
                    <>
                      <EyeOff className="h-4 w-4 text-slate-500" />
                      Show Live Bars
                    </>
                  )}
                </button>
                <button
                  onClick={() => send({ type: "REVEAL_NOW" })}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-amber-400 px-4 py-2.5 text-xs font-bold text-slate-900 shadow-sm transition hover:bg-amber-500 active:scale-[0.98]"
                >
                  <BarChart3 className="h-4 w-4" />
                  Show Results
                </button>
              </div>
            </div>

            {/* Dramatic Question Card */}
            <div
              key={state.currentQuestion.id}
              className="animate-question-card-in overflow-hidden rounded-3xl border border-white/90 bg-white/95 shadow-xl shadow-indigo-100/70 backdrop-blur-md"
            >
              <div
                className={`h-2 w-full bg-gradient-to-r ${
                  isPollQ
                    ? "from-teal-500 via-cyan-500 to-sky-500"
                    : "from-indigo-500 via-violet-500 to-sky-500"
                }`}
              />
              <div className="px-6 py-8 text-center sm:px-12 sm:py-12">
                <div className="mb-4 flex flex-wrap items-center justify-center gap-2">
                  <span
                    className={`rounded-full px-3.5 py-1 text-xs font-bold uppercase tracking-wider ${
                      isPollQ
                        ? "bg-teal-50 text-teal-700 ring-1 ring-teal-200/70"
                        : "bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200/70"
                    }`}
                  >
                    {isPollQ ? "Live Poll" : "Question"} {state.questionIndex + 1} of{" "}
                    {state.totalQuestions}
                  </span>
                </div>
                <h2 className="text-2xl font-extrabold leading-snug tracking-tight text-slate-900 sm:text-4xl lg:text-[2.65rem]">
                  {state.currentQuestion.prompt}
                </h2>
              </div>
            </div>

            {/* Options / Live Visualization */}
            {isWordCloudQ && state.showLiveBars ? (
              <WordCloudView
                words={state.liveWords ?? []}
                totalResponses={state.answeredCount}
              />
            ) : isOpenTextQ && state.showLiveBars ? (
              <OpenTextWall responses={state.liveTexts ?? []} />
            ) : isRatingQ && state.liveCounts ? (
              <RatingChart
                scaleMax={ratingScale}
                counts={state.liveCounts}
                totalVotes={state.answeredCount}
              />
            ) : isPollQ && state.currentQuestion.type === "poll" && state.liveCounts ? (
              <LivePollChart
                options={state.currentQuestion.options}
                counts={state.liveCounts}
                totalVotes={state.answeredCount}
                enableSound={!soundMuted}
              />
            ) : isWordCloudQ ? (
              <WordCloudView words={[]} totalResponses={state.answeredCount} />
            ) : isOpenTextQ ? (
              <OpenTextWall responses={[]} />
            ) : isRatingQ ? (
              <div className="rounded-3xl border border-amber-200 bg-white/85 px-6 py-8 text-center text-sm font-semibold text-amber-800 shadow-sm backdrop-blur-sm">
                Audience is rating on a scale of 1 to {ratingScale} — click &ldquo;Show Live Bars&rdquo; to watch live results!
              </div>
            ) : isTFQ ? (
              <div key={`opts-${state.currentQuestion.id}`} className="grid grid-cols-2 gap-4 sm:gap-6">
                {[
                  { label: "True", bg: "from-emerald-500 to-teal-500", border: "border-emerald-300", icon: "✓" },
                  { label: "False", bg: "from-rose-500 to-red-500", border: "border-rose-300", icon: "✗" },
                ].map((tf, idx) => {
                  const liveCount = state.liveCounts ? state.liveCounts[idx] ?? 0 : null;
                  return (
                    <div
                      key={tf.label}
                      className={`animate-option-tile-in flex flex-col items-center justify-center rounded-3xl border-2 ${tf.border} bg-gradient-to-br ${tf.bg} px-6 py-10 text-white shadow-lg sm:py-12`}
                      style={{ animationDelay: `${idx * 80}ms` }}
                    >
                      <span className="text-4xl font-black sm:text-5xl">{tf.icon}</span>
                      <span className="mt-2 text-2xl font-black sm:text-3xl">{tf.label}</span>
                      {liveCount !== null && (
                        <span className="mt-3 rounded-full bg-black/20 px-4 py-1 text-sm font-extrabold">
                          {liveCount} {liveCount === 1 ? "vote" : "votes"}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
            <div key={`opts-${state.currentQuestion.id}`} className="grid gap-4 sm:grid-cols-2">
              {state.currentQuestion.options.map((opt, idx) => {
                const style = OPTION_STYLES[idx] ?? OPTION_STYLES[0];
                const liveCount = state.liveCounts ? state.liveCounts[idx] ?? 0 : null;
                const livePct =
                  liveCount !== null && state.answeredCount > 0
                    ? Math.round((liveCount / state.answeredCount) * 100)
                    : 0;
                return (
                  <div
                    key={idx}
                    className={`animate-option-tile-in relative overflow-hidden rounded-2xl border-2 ${style.border} ${style.softBg} p-5 shadow-md shadow-slate-200/50 sm:p-6`}
                    style={{ animationDelay: `${idx * 70}ms` }}
                  >
                    {liveCount !== null && (
                      <div
                        className={`absolute inset-y-0 left-0 opacity-20 transition-all duration-300 ${style.bar}`}
                        style={{ width: `${livePct}%` }}
                      />
                    )}
                    <div className="relative flex items-center justify-between gap-3">
                      <div className="flex items-center gap-4">
                        <span
                          className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-lg font-black shadow-sm ${style.bg}`}
                        >
                          {style.label}
                        </span>
                        <span className="text-lg font-extrabold leading-snug text-slate-900 sm:text-xl">
                          {opt}
                        </span>
                      </div>
                      {liveCount !== null && (
                        <span className="rounded-xl bg-white/90 px-3 py-1.5 text-base font-black text-slate-900 shadow-xs ring-1 ring-slate-200">
                          {liveCount}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            )}

            {/* Corner Brand & Late-Joiner Room Code Pill */}
            <div className="flex justify-center pt-1">
              <div className="inline-flex items-center gap-2.5 rounded-full border border-white/90 bg-white/80 px-4 py-1.5 text-xs font-semibold text-slate-600 shadow-xs backdrop-blur-sm">
                <img
                  src="/logo.png"
                  alt="jkquiz.com"
                  className="h-5 w-5 rounded-md object-contain"
                />
                <span className="font-bold text-slate-800">jkquiz.com</span>
                <span className="text-slate-300">•</span>
                <span>
                  Join with code{" "}
                  <span className="font-mono text-sm font-black tracking-wider text-indigo-700">
                    {state.code}
                  </span>
                </span>
              </div>
            </div>
          </div>
          );
        })()}

        {/* ---------- REVEAL ---------- */}
        {state.phase === "reveal" && state.currentQuestion && state.reveal && (() => {
          const isPoll = isPollQuestionType(state.reveal.questionType);
          const isWordCloud = state.reveal.questionType === "word_cloud";
          const isOpenText = state.reveal.questionType === "open_text";
          const isRating = state.reveal.questionType === "rating";
          const ratingScale = getRatingScaleMax(state.currentQuestion);
          const maxVotes = Math.max(0, ...state.reveal.counts);
          const topIdx = maxVotes > 0 ? state.reveal.counts.indexOf(maxVotes) : -1;
          return (
          <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div
                  className={`text-xs font-bold uppercase tracking-wider ${
                    isPoll ? "text-teal-600" : "text-emerald-600"
                  }`}
                >
                  {isPoll ? "Poll Results" : "Results"} • Question {state.questionIndex + 1} of{" "}
                  {state.totalQuestions}
                </div>
                <h2 className="mt-1 text-2xl font-extrabold text-slate-900 sm:text-3xl">
                  {state.currentQuestion.prompt}
                </h2>
              </div>

              <div className="flex items-center gap-2.5">
                {!isLastQuestion ? (
                  <>
                    {!state.isPollOnly && (
                      <button
                        onClick={() => send({ type: "SHOW_LEADERBOARD" })}
                        className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-800 transition hover:bg-slate-50"
                      >
                        <Trophy className="h-4 w-4 text-amber-500" />
                        Leaderboard
                      </button>
                    )}
                    <button
                      onClick={() => send({ type: "NEXT_QUESTION" })}
                      className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-indigo-700"
                    >
                      {state.isPollOnly ? "Next Poll" : "Next Question"}
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </>
                ) : (
                  <button
                    onClick={() => send({ type: "END_QUIZ" })}
                    className={`inline-flex cursor-pointer items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold text-white shadow-sm transition ${
                      state.isPollOnly
                        ? "bg-teal-600 hover:bg-teal-700"
                        : "bg-emerald-600 hover:bg-emerald-700"
                    }`}
                  >
                    <Trophy className="h-4 w-4" />
                    {state.isPollOnly ? "Poll Summary" : "Final Results"}
                  </button>
                )}
              </div>
            </div>

            <div className={`grid grid-cols-2 gap-3 ${isPoll ? "sm:grid-cols-2" : "sm:grid-cols-3"}`}>
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="text-xs font-medium text-slate-500">
                  {isPoll ? "Total Votes" : "Responses"}
                </div>
                <div className="mt-1 text-2xl font-black text-slate-900">
                  {state.reveal.totalAnswered}{" "}
                  <span className="text-sm font-semibold text-slate-400">/ {state.reveal.totalPlayers}</span>
                </div>
              </div>
              {isPoll ? (
                <div className="rounded-2xl border border-teal-200 bg-teal-50 p-4 shadow-sm">
                  <div className="text-xs font-medium text-teal-700">
                    {isRating
                      ? "Average Rating"
                      : isWordCloud
                        ? "Top Word"
                        : isOpenText
                          ? "Anonymous Mode"
                          : "Most Popular"}
                  </div>
                  <div className="mt-1 truncate text-lg font-extrabold text-teal-900">
                    {isRating
                      ? `${(state.reveal.averageRating ?? 0).toFixed(1)} / ${ratingScale}`
                      : isWordCloud
                        ? state.reveal.wordCounts?.[0]?.word
                          ? `${state.reveal.wordCounts[0].word} (${state.reveal.wordCounts[0].count})`
                          : "No words yet"
                        : isOpenText
                          ? `${state.reveal.textResponses?.length ?? 0} answers`
                          : topIdx >= 0
                            ? `${OPTION_STYLES[topIdx]?.label}: ${state.currentQuestion.options[topIdx]}`
                            : "No votes yet"}
                  </div>
                </div>
              ) : (
                <>
                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 shadow-sm">
                    <div className="text-xs font-medium text-emerald-700">Correct Rate</div>
                    <div className="mt-1 text-2xl font-black text-emerald-700">{state.reveal.correctPct}%</div>
                  </div>
                  <div className="col-span-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:col-span-1">
                    <div className="text-xs font-medium text-slate-500">Correct Answer</div>
                    <div className="mt-1 truncate text-lg font-extrabold text-slate-900">
                      {OPTION_STYLES[state.reveal.correctOption]?.label}:{" "}
                      {state.currentQuestion.options[state.reveal.correctOption]}
                    </div>
                  </div>
                </>
              )}
            </div>

            {isWordCloud ? (
              <WordCloudView
                words={state.reveal.wordCounts ?? []}
                totalResponses={state.reveal.totalAnswered}
              />
            ) : isOpenText ? (
              <OpenTextWall responses={state.reveal.textResponses ?? []} />
            ) : isRating ? (
              <RatingChart
                scaleMax={ratingScale}
                counts={state.reveal.counts}
                totalVotes={state.reveal.totalAnswered}
              />
            ) : isPoll ? (
              <LivePollChart
                options={state.currentQuestion.options}
                counts={state.reveal.counts}
                totalVotes={state.reveal.totalAnswered}
                isFinal
                enableSound={false}
              />
            ) : (
            <div className="space-y-3 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
              {state.currentQuestion.options.map((opt, idx) => {
                const style = OPTION_STYLES[idx] ?? OPTION_STYLES[0];
                const count = state.reveal?.counts[idx] ?? 0;
                const pct =
                  state.reveal && state.reveal.totalAnswered > 0
                    ? Math.round((count / state.reveal.totalAnswered) * 100)
                    : 0;
                const isCorrect = !isPoll && idx === state.reveal?.correctOption;
                const isTopVote = isPoll && maxVotes > 0 && count === maxVotes;
                return (
                  <div
                    key={idx}
                    className={`rounded-2xl border p-4 transition ${
                      isCorrect
                        ? "border-emerald-400 bg-emerald-50 ring-2 ring-emerald-200"
                        : isTopVote
                          ? "border-teal-400 bg-teal-50 ring-2 ring-teal-200"
                          : "border-slate-200 bg-slate-50"
                    }`}
                  >
                    <div className="mb-2 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-sm font-black ${style.bg}`}
                        >
                          {style.label}
                        </span>
                        <span className="text-base font-bold text-slate-900 sm:text-lg">{opt}</span>
                        {isCorrect && <CheckCircle2 className="h-5 w-5 text-emerald-600" />}
                        {isTopVote && (
                          <span className="rounded-full bg-teal-600 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                            Top Choice
                          </span>
                        )}
                      </div>
                      <div className="flex items-baseline gap-2">
                        <span className="text-xl font-black text-slate-900">{count}</span>
                        <span className="text-xs font-semibold text-slate-500">{pct}%</span>
                      </div>
                    </div>
                    <div className="h-3.5 w-full overflow-hidden rounded-full bg-slate-200">
                      <div
                        className={`h-full rounded-full transition-all duration-700 ease-out ${
                          isCorrect ? "bg-emerald-500" : isTopVote ? "bg-teal-500" : style.bar
                        }`}
                        style={{ width: `${Math.max(count > 0 ? 4 : 0, pct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
            )}

            {/* Corner Brand & Late-Joiner Room Code Pill */}
            <div className="flex justify-center pt-1">
              <div className="inline-flex items-center gap-2.5 rounded-full border border-white/90 bg-white/80 px-4 py-1.5 text-xs font-semibold text-slate-600 shadow-xs backdrop-blur-sm">
                <img
                  src="/logo.png"
                  alt="jkquiz.com"
                  className="h-5 w-5 rounded-md object-contain"
                />
                <span className="font-bold text-slate-800">jkquiz.com</span>
                <span className="text-slate-300">•</span>
                <span>
                  Join with code{" "}
                  <span className="font-mono text-sm font-black tracking-wider text-indigo-700">
                    {state.code}
                  </span>
                </span>
              </div>
            </div>
          </div>
          );
        })()}

        {/* ---------- LEADERBOARD ---------- */}
        {state.phase === "leaderboard" && (
          <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-100 text-amber-600">
                  <Trophy className="h-6 w-6" />
                </div>
                <div>
                  <h2 className="text-2xl font-bold text-slate-900">Leaderboard</h2>
                  <p className="text-xs text-slate-500">
                    After question {state.questionIndex + 1} of {state.totalQuestions}
                  </p>
                </div>
              </div>

              <button
                onClick={() => send({ type: isLastQuestion ? "END_QUIZ" : "NEXT_QUESTION" })}
                className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-indigo-700"
              >
                {isLastQuestion ? "Final Results" : "Next Question"}
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>

            <LeaderboardList entries={state.leaderboard} />
          </div>
        )}

        {/* ---------- ENDED / POLL SUMMARY OR ANIMATED PODIUM ---------- */}
        {state.phase === "ended" && state.isPollOnly && (
          <PollResultsSummary
            quizTitle={state.quizTitle}
            pollSummaries={state.pollSummaries ?? []}
            onExportCsv={() =>
              downloadPollResultsCsv(state.quizTitle, state.code, state.pollSummaries ?? [])
            }
            onGoHome={() => navigate("/")}
          />
        )}

        {state.phase === "ended" && !state.isPollOnly && (
          <FinalPodium
            quizTitle={state.quizTitle}
            standings={state.finalStandings}
            onExportCsv={() =>
              downloadStandingsCsv(state.quizTitle, state.code, state.finalStandings)
            }
            onGoHome={() => navigate("/")}
          />
        )}
      </main>

      {(state.phase === "question" || state.phase === "reveal" || state.phase === "leaderboard") && (
        <div className="border-t border-slate-200 bg-white px-4 py-2.5 text-right sm:px-6">
          <button
            onClick={() => {
              if (
                window.confirm(
                  state.isPollOnly
                    ? "End this poll early and show the summary?"
                    : "End this quiz early and show final results?"
                )
              ) {
                send({ type: "END_QUIZ" });
              }
            }}
            className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-500 transition hover:text-rose-600"
          >
            <StopCircle className="h-3.5 w-3.5" />
            {state.isPollOnly ? "End Poll" : "End Quiz"}
          </button>
        </div>
      )}

      {/* Floating Live Emoji Reactions */}
      {reactions.length > 0 && (
        <div className="pointer-events-none fixed inset-0 z-40 overflow-hidden" aria-hidden="true">
          {reactions.map((r) => (
            <span
              key={r.id}
              className="animate-emoji-float fixed bottom-8 text-4xl drop-shadow-sm sm:text-5xl"
              style={{ right: `${r.rightPct}%` }}
            >
              {r.emoji}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function PollResultsSummary({
  quizTitle,
  pollSummaries,
  onExportCsv,
  onGoHome,
}: {
  quizTitle: string;
  pollSummaries: PollSummary[];
  onExportCsv: () => void;
  onGoHome: () => void;
}) {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-xs font-bold uppercase tracking-widest text-teal-600">
            Poll Summary • Anonymous Votes
          </div>
          <h2 className="text-3xl font-extrabold text-slate-900">{quizTitle}</h2>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={onExportCsv}
            className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-800 hover:bg-slate-50"
          >
            <Download className="h-4 w-4" />
            Export Votes CSV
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

      {pollSummaries.length === 0 ? (
        <div className="rounded-3xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 shadow-sm">
          No poll votes were recorded.
        </div>
      ) : (
        <div className="space-y-5">
          {pollSummaries.map((poll, pIdx) => {
            const maxVotes = Math.max(0, ...poll.counts);
            return (
              <div
                key={poll.questionId}
                className="animate-pop-in rounded-3xl border border-slate-200 bg-white p-6 shadow-sm"
              >
                <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider text-teal-600">
                      Poll {pIdx + 1}
                    </div>
                    <h3 className="mt-0.5 text-xl font-extrabold text-slate-900">{poll.prompt}</h3>
                  </div>
                  <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700">
                    {poll.totalVotes} {poll.totalVotes === 1 ? "vote" : "votes"}
                  </span>
                </div>

                {poll.questionType === "word_cloud" ? (
                  <WordCloudView words={poll.wordCounts ?? []} totalResponses={poll.totalVotes} />
                ) : poll.questionType === "open_text" ? (
                  <OpenTextWall responses={poll.textResponses ?? []} />
                ) : poll.questionType === "rating" ? (
                  <RatingChart
                    scaleMax={poll.scaleMax ?? (poll.options.length === 10 ? 10 : 5)}
                    counts={poll.counts}
                    totalVotes={poll.totalVotes}
                  />
                ) : (
                <div className="space-y-2.5">
                  {poll.options.map((opt, idx) => {
                    const style = OPTION_STYLES[idx] ?? OPTION_STYLES[0];
                    const count = poll.counts[idx] ?? 0;
                    const pct = poll.totalVotes > 0 ? Math.round((count / poll.totalVotes) * 100) : 0;
                    const isWinner = maxVotes > 0 && count === maxVotes;
                    return (
                      <div
                        key={idx}
                        className={`rounded-2xl border p-3.5 ${
                          isWinner
                            ? "border-teal-400 bg-teal-50 ring-2 ring-teal-200"
                            : "border-slate-200 bg-slate-50"
                        }`}
                      >
                        <div className="mb-1.5 flex items-center justify-between gap-3">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span
                              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-black ${style.bg}`}
                            >
                              {style.label}
                            </span>
                            <span className="truncate text-sm font-bold text-slate-900 sm:text-base">
                              {opt}
                            </span>
                            {isWinner && (
                              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-teal-600 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                                <Trophy className="h-3 w-3" />
                                Winner
                              </span>
                            )}
                          </div>
                          <div className="flex shrink-0 items-baseline gap-2">
                            <span className="text-lg font-black text-slate-900">{count}</span>
                            <span className="text-xs font-semibold text-slate-500">{pct}%</span>
                          </div>
                        </div>
                        <div className="h-3 w-full overflow-hidden rounded-full bg-slate-200">
                          <div
                            className={`h-full rounded-full transition-all duration-500 ${
                              isWinner ? "bg-teal-500" : style.bar
                            }`}
                            style={{ width: `${Math.max(count > 0 ? 4 : 0, pct)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function LeaderboardList({ entries }: { entries: LeaderboardEntry[] }) {
  if (entries.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 shadow-sm">
        No scores recorded yet.
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      {entries.map((e) => (
        <div
          key={e.playerId}
          className="animate-pop-in flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-4 py-3.5 shadow-sm"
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
  );
}

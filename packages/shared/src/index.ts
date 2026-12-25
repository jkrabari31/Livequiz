export type QuestionType = "mcq" | "poll" | "word_cloud" | "open_text" | "rating";

export function isPollQuestionType(type: QuestionType): boolean {
  return type === "poll" || type === "word_cloud" || type === "open_text" || type === "rating";
}

export function isTrueFalseQuestion(q: { type: QuestionType; config?: Record<string, unknown> }): boolean {
  return q.type === "mcq" && q.config?.subtype === "true_false";
}

export function getRatingScaleMax(q: { config?: Record<string, unknown> }): 5 | 10 {
  return q.config?.scaleMax === 10 ? 10 : 5;
}

export interface WordCountEntry {
  word: string;
  count: number;
}

export interface SessionSummary {
  id: string;
  quiz_id: string | null;
  quiz_title: string;
  room_code: string;
  player_count: number;
  question_count: number;
  started_at: number;
  ended_at: number;
  is_poll?: boolean;
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
}

export interface AuthResponse {
  user: AuthUser;
  token: string;
}

export const REACTION_EMOJIS = ["🔥", "👏", "😂", "😮", "❤️", "🎉"] as const;
export type ReactionEmoji = (typeof REACTION_EMOJIS)[number];

export interface QuizQuestion {
  id: string;
  type: QuestionType;
  prompt: string;
  options: string[];
  correctAnswer: number;
  timeLimitSec: number;
  points: number;
  /** Reserved for future question types (e.g., image URL, poll mode, multi-select). */
  config?: Record<string, unknown>;
}

/** Question payload sent to audience phones while the timer is active (never includes correctAnswer). */
export interface PublicQuestion {
  id: string;
  type: QuestionType;
  prompt: string;
  options: string[];
  timeLimitSec: number;
  points: number;
  config?: Record<string, unknown>;
}

export interface Quiz {
  id: string;
  title: string;
  description: string;
  questions: QuizQuestion[];
  createdAt: number;
  updatedAt: number;
}

export interface QuizSummary {
  id: string;
  title: string;
  description: string;
  questionCount: number;
  isPoll?: boolean;
  updatedAt: number;
}

export interface CreateQuizInput {
  title: string;
  description?: string;
  questions: QuizQuestion[];
}

export type RoomPhase = "lobby" | "question" | "reveal" | "leaderboard" | "ended";

export interface PlayerSummary {
  id: string;
  name: string;
  connected: boolean;
  score: number;
  correctCount: number;
  answeredCount: number;
  streak: number;
}

export interface LeaderboardEntry {
  playerId: string;
  name: string;
  score: number;
  correctCount: number;
  rank: number;
  lastDelta: number;
  streak: number;
}

export interface RevealData {
  questionId: string;
  questionType: QuestionType;
  /** -1 for poll questions (no right answer). */
  correctOption: number;
  counts: number[];
  totalAnswered: number;
  totalPlayers: number;
  correctPct: number;
  wordCounts?: WordCountEntry[];
  textResponses?: string[];
  averageRating?: number;
}

export interface PlayerReveal {
  questionId: string;
  questionType: QuestionType;
  selectedOption: number | null;
  /** -1 for poll questions (no right answer). */
  correctOption: number;
  isCorrect: boolean;
  pointsEarned: number;
  totalScore: number;
  rank: number;
  totalPlayers: number;
  streak: number;
  counts?: number[];
  totalAnswered?: number;
  submittedText?: string;
  wordCounts?: WordCountEntry[];
  averageRating?: number;
}

export interface PollSummary {
  questionId: string;
  questionType?: QuestionType;
  prompt: string;
  options: string[];
  counts: number[];
  totalVotes: number;
  wordCounts?: WordCountEntry[];
  textResponses?: string[];
  averageRating?: number;
  scaleMax?: 5 | 10;
}

export interface HostState {
  code: string;
  sessionId: string;
  quizTitle: string;
  isPollOnly?: boolean;
  phase: RoomPhase;
  questionIndex: number;
  totalQuestions: number;
  currentQuestion: QuizQuestion | null;
  startedAt: number | null;
  endTime: number | null;
  serverTime: number;
  players: PlayerSummary[];
  answeredCount: number;
  connectedCount: number;
  showLiveBars: boolean;
  liveCounts: number[] | null;
  liveWords?: WordCountEntry[] | null;
  liveTexts?: string[] | null;
  reveal: RevealData | null;
  leaderboard: LeaderboardEntry[];
  finalStandings: LeaderboardEntry[];
  pollSummaries?: PollSummary[];
}

export interface PlayerState {
  code: string;
  quizTitle: string;
  isPollOnly?: boolean;
  phase: RoomPhase;
  playerId: string;
  name: string;
  score: number;
  correctCount: number;
  answeredCount: number;
  streak: number;
  rank: number;
  totalPlayers: number;
  questionIndex: number;
  totalQuestions: number;
  currentQuestion: PublicQuestion | null;
  startedAt: number | null;
  endTime: number | null;
  serverTime: number;
  lockedOption: number | null;
  lockedText?: string | null;
  lastReveal: PlayerReveal | null;
}

// ---------- WebSocket Protocol ----------

export type ClientToServerMessage =
  | { type: "HOST_AUTH"; hostToken: string }
  | { type: "PLAYER_JOIN"; playerId: string; name: string }
  | { type: "START_QUIZ" }
  | { type: "NEXT_QUESTION" }
  | { type: "REVEAL_NOW" }
  | { type: "SHOW_LEADERBOARD" }
  | { type: "END_QUIZ" }
  | { type: "SET_LIVE_BARS"; enabled: boolean }
  | { type: "KICK_PLAYER"; playerId: string }
  | { type: "SUBMIT_ANSWER"; questionId: string; optionIndex: number }
  | { type: "SUBMIT_TEXT"; questionId: string; text: string }
  | { type: "SEND_REACTION"; emoji: ReactionEmoji }
  | { type: "PING"; clientTime: number };

export type ServerToClientMessage =
  | { type: "HOST_STATE"; state: HostState }
  | { type: "PLAYER_STATE"; state: PlayerState }
  | { type: "PLAYERS_UPDATED"; players: PlayerSummary[]; connectedCount: number }
  | {
      type: "PROGRESS";
      answeredCount: number;
      totalPlayers: number;
      connectedCount: number;
      liveCounts: number[] | null;
      liveWords?: WordCountEntry[] | null;
      liveTexts?: string[] | null;
    }
  | { type: "ANSWER_LOCKED"; questionId: string; optionIndex: number; text?: string }
  | {
      type: "QUESTION_STARTED";
      questionIndex: number;
      totalQuestions: number;
      question: PublicQuestion;
      startedAt: number;
      endTime: number;
      serverTime: number;
    }
  | {
      type: "HOST_QUESTION_STARTED";
      questionIndex: number;
      totalQuestions: number;
      question: QuizQuestion;
      startedAt: number;
      endTime: number;
      serverTime: number;
    }
  | { type: "HOST_REVEAL"; reveal: RevealData; leaderboard: LeaderboardEntry[] }
  | { type: "PLAYER_REVEAL"; reveal: PlayerReveal }
  | { type: "LEADERBOARD"; leaderboard: LeaderboardEntry[]; questionIndex: number; totalQuestions: number }
  | {
      type: "QUIZ_ENDED";
      finalStandings: LeaderboardEntry[];
      sessionId: string;
      isPollOnly?: boolean;
      pollSummaries?: PollSummary[];
    }
  | {
      type: "PLAYER_ENDED";
      rank: number;
      totalScore: number;
      correctCount: number;
      totalQuestions: number;
      totalPlayers: number;
      isPollOnly?: boolean;
    }
  | { type: "KICKED"; reason: string }
  | { type: "EMOJI_REACTION"; id: string; emoji: ReactionEmoji }
  | { type: "ERROR"; message: string }
  | { type: "PONG"; clientTime: number; serverTime: number };

// ---------- Utilities ----------

export const OPTION_LABELS = ["A", "B", "C", "D"] as const;

export const MIN_NAME_LENGTH = 2;
export const MAX_NAME_LENGTH = 24;

export function sanitizePlayerName(raw: string): string {
  return raw.trim().replace(/\s+/g, " ").slice(0, MAX_NAME_LENGTH);
}

export function isValidPlayerName(raw: string): boolean {
  const cleaned = sanitizePlayerName(raw);
  return cleaned.length >= MIN_NAME_LENGTH && cleaned.length <= MAX_NAME_LENGTH;
}

export function normalizeRoomCode(raw: string): string {
  return raw.replace(/\D/g, "").slice(0, 6);
}

/**
 * Speed-weighted score:
 * - Wrong answer: 0 points
 * - Correct answer: 50% base points + up to 50% speed bonus based on remaining time
 */
export function calculateScore(
  isCorrect: boolean,
  maxPoints: number,
  startedAt: number,
  endTime: number,
  answeredAt: number
): number {
  if (!isCorrect) return 0;
  const duration = Math.max(1000, endTime - startedAt);
  const clampedAnswer = Math.min(endTime, Math.max(startedAt, answeredAt));
  const remainingRatio = Math.max(0, Math.min(1, (endTime - clampedAnswer) / duration));
  const raw = maxPoints * (0.5 + 0.5 * remainingRatio);
  return Math.round(raw);
}

export function toPublicQuestion(q: QuizQuestion): PublicQuestion {
  return {
    id: q.id,
    type: q.type,
    prompt: q.prompt,
    options: q.options,
    timeLimitSec: q.timeLimitSec,
    points: q.points,
    ...(q.config ? { config: q.config } : {}),
  };
}

export function validateQuizInput(input: CreateQuizInput): string | null {
  if (!input.title || !input.title.trim()) {
    return "Quiz title is required.";
  }
  if (!Array.isArray(input.questions) || input.questions.length === 0) {
    return "Add at least one question.";
  }
  for (let i = 0; i < input.questions.length; i++) {
    const q = input.questions[i];
    if (!q.prompt || !q.prompt.trim()) {
      return `Question ${i + 1} prompt is required.`;
    }
    if (q.type === "word_cloud" || q.type === "open_text") {
      // No options required for free-text poll types
    } else if (q.type === "rating") {
      if (!Array.isArray(q.options) || q.options.length < 2 || q.options.length > 10) {
        return `Rating question ${i + 1} must have a valid scale (1–5 or 1–10).`;
      }
    } else {
      if (!Array.isArray(q.options) || q.options.length < 2 || q.options.length > 4) {
        return `Question ${i + 1} must have 2 to 4 options.`;
      }
      for (let j = 0; j < q.options.length; j++) {
        if (!q.options[j] || !q.options[j].trim()) {
          return `Question ${i + 1}, option ${OPTION_LABELS[j] ?? j + 1} cannot be empty.`;
        }
      }
    }
    if (
      !isPollQuestionType(q.type) &&
      (typeof q.correctAnswer !== "number" ||
        q.correctAnswer < 0 ||
        q.correctAnswer >= q.options.length)
    ) {
      return `Question ${i + 1} must have a valid correct option.`;
    }
    if (typeof q.timeLimitSec !== "number" || q.timeLimitSec < 5 || q.timeLimitSec > 180) {
      return `Question ${i + 1} timer must be between 5 and 180 seconds.`;
    }
    if (typeof q.points !== "number" || q.points < 100 || q.points > 5000) {
      return `Question ${i + 1} points must be between 100 and 5000.`;
    }
  }
  return null;
}

export const SAMPLE_QUIZ_QUESTIONS: QuizQuestion[] = [
  {
    id: "q-1",
    type: "mcq",
    prompt: "Which planet is known as the Red Planet?",
    options: ["Earth", "Mars", "Jupiter", "Venus"],
    correctAnswer: 1,
    timeLimitSec: 15,
    points: 1000,
  },
  {
    id: "q-2",
    type: "mcq",
    prompt: "What does HTTP stand for?",
    options: [
      "HyperText Transfer Protocol",
      "High Transfer Text Process",
      "Host Terminal Transport Path",
      "Hyperlink Transmission Tool",
    ],
    correctAnswer: 0,
    timeLimitSec: 15,
    points: 1000,
  },
  {
    id: "q-3",
    type: "mcq",
    prompt: "Which protocol powers instant two-way live quizzes in the browser?",
    options: ["FTP", "SMTP", "WebSocket", "IMAP"],
    correctAnswer: 2,
    timeLimitSec: 15,
    points: 1000,
  },
  {
    id: "q-4",
    type: "mcq",
    prompt: "How many sides does a regular hexagon have?",
    options: ["5", "6", "7", "8"],
    correctAnswer: 1,
    timeLimitSec: 12,
    points: 1000,
  },
  {
    id: "q-5",
    type: "mcq",
    prompt: "Which ocean is the largest on Earth?",
    options: ["Atlantic", "Indian", "Arctic", "Pacific"],
    correctAnswer: 3,
    timeLimitSec: 15,
    points: 1000,
  },
];

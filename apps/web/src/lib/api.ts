import type {
  AuthResponse,
  AuthUser,
  CreateQuizInput,
  LeaderboardEntry,
  PollSummary,
  Quiz,
  QuizSummary,
  SessionSummary,
} from "@panquiz/shared";

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, "") ?? "";
const AUTH_TOKEN_KEY = "panquiz_auth_token";

export function getAuthToken(): string | null {
  try {
    return localStorage.getItem(AUTH_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAuthToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(AUTH_TOKEN_KEY, token);
    else localStorage.removeItem(AUTH_TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

export function getApiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

export function getRoomWsUrl(code: string): string {
  if (API_BASE) {
    const wsBase = API_BASE.replace(/^http/, "ws");
    return `${wsBase}/api/rooms/${code}/ws`;
  }
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}/api/rooms/${code}/ws`;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getAuthToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...((init?.headers as Record<string, string> | undefined) ?? {}),
  };
  const res = await fetch(getApiUrl(path), {
    ...init,
    headers,
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export const api = {
  register: (name: string, email: string, password: string) =>
    request<AuthResponse>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ name, email, password }),
    }),
  login: (email: string, password: string) =>
    request<AuthResponse>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  logout: () => request<{ ok: boolean }>("/api/auth/logout", { method: "POST" }),
  me: () => request<{ user: AuthUser }>("/api/auth/me"),
  listQuizzes: () => request<{ quizzes: QuizSummary[] }>("/api/quizzes"),
  getQuiz: (id: string) => request<{ quiz: Quiz }>(`/api/quizzes/${id}`),
  createQuiz: (input: CreateQuizInput) =>
    request<{ quiz: Quiz }>("/api/quizzes", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  updateQuiz: (id: string, input: CreateQuizInput) =>
    request<{ quiz: Quiz }>(`/api/quizzes/${id}`, {
      method: "PUT",
      body: JSON.stringify(input),
    }),
  deleteQuiz: (id: string) => request<{ ok: boolean }>(`/api/quizzes/${id}`, { method: "DELETE" }),
  duplicateQuiz: (id: string) =>
    request<{ quiz: QuizSummary }>(`/api/quizzes/${id}/duplicate`, { method: "POST" }),
  listSessions: () => request<{ sessions: SessionSummary[] }>("/api/sessions"),
  downloadSessionCsv: async (sessionId: string, title: string, roomCode: string) => {
    const token = getAuthToken();
    const res = await fetch(getApiUrl(`/api/sessions/${sessionId}/csv`), {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      throw new Error("Could not download CSV.");
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const safe = title.replace(/[^a-zA-Z0-9-_]+/g, "-").slice(0, 40) || "session";
    a.download = `${safe}-${roomCode}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  },
  createRoom: (quizId: string) =>
    request<{ code: string; hostToken: string; quizTitle: string; questionCount: number }>(
      "/api/rooms",
      {
        method: "POST",
        body: JSON.stringify({ quizId }),
      }
    ),
  getRoomMeta: (code: string) =>
    request<{ code: string; quizTitle: string; phase: string; playerCount: number; questionCount: number }>(
      `/api/rooms/${code}`
    ),
};

export function downloadStandingsCsv(quizTitle: string, code: string, standings: LeaderboardEntry[]): void {
  const escape = (v: string | number) => {
    const s = String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [
    ["Rank", "Name", "Score", "Correct Answers"].join(","),
    ...standings.map((s) => [s.rank, escape(s.name), s.score, s.correctCount].join(",")),
  ];
  const blob = new Blob([lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  const safe = quizTitle.replace(/[^a-zA-Z0-9-_]+/g, "-").slice(0, 40) || "quiz";
  a.download = `${safe}-${code}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadPollResultsCsv(
  quizTitle: string,
  code: string,
  pollSummaries: PollSummary[]
): void {
  const escape = (v: string | number) => {
    const s = String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines: string[] = [["Question", "Type", "Response / Option", "Count", "Percentage / Info"].join(",")];
  for (const poll of pollSummaries) {
    const pType = poll.questionType ?? "poll";
    if (pType === "word_cloud") {
      for (const wc of poll.wordCounts ?? []) {
        lines.push([escape(poll.prompt), "Word Cloud", escape(wc.word), wc.count, ""].join(","));
      }
    } else if (pType === "open_text") {
      for (const txt of poll.textResponses ?? []) {
        lines.push([escape(poll.prompt), "Open Text", escape(txt), 1, ""].join(","));
      }
    } else if (pType === "rating") {
      const avg = poll.averageRating ?? 0;
      const scale = poll.scaleMax ?? poll.options.length;
      poll.options.forEach((opt, idx) => {
        const votes = poll.counts[idx] ?? 0;
        const pct = poll.totalVotes > 0 ? Math.round((votes / poll.totalVotes) * 100) : 0;
        lines.push(
          [escape(poll.prompt), `Rating 1-${scale}`, escape(opt), votes, `${pct}% (Avg: ${avg}/${scale})`].join(",")
        );
      });
    } else {
      const maxVotes = Math.max(0, ...poll.counts);
      poll.options.forEach((opt, idx) => {
        const votes = poll.counts[idx] ?? 0;
        const pct = poll.totalVotes > 0 ? Math.round((votes / poll.totalVotes) * 100) : 0;
        const isWinner = maxVotes > 0 && votes === maxVotes ? "Winner" : "";
        lines.push([escape(poll.prompt), "Poll", escape(opt), votes, `${pct}% ${isWinner}`.trim()].join(","));
      });
    }
  }
  const blob = new Blob([lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  const safe = quizTitle.replace(/[^a-zA-Z0-9-_]+/g, "-").slice(0, 40) || "poll";
  a.download = `${safe}-poll-results-${code}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

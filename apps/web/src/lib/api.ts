import type { CreateQuizInput, LeaderboardEntry, Quiz, QuizSummary } from "@panquiz/shared";

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, "") ?? "";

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
  const res = await fetch(getApiUrl(path), {
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    ...init,
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export const api = {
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

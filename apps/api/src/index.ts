import {
  SAMPLE_QUIZ_QUESTIONS,
  normalizeRoomCode,
  validateQuizInput,
  type CreateQuizInput,
  type LeaderboardEntry,
  type Quiz,
  type QuizSummary,
} from "@panquiz/shared";
import type { Env } from "./types";
export { QuizRoom } from "./quiz-room";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...CORS_HEADERS,
    },
  });
}

let dbReady = false;

async function ensureDbReady(db: D1Database): Promise<void> {
  if (dbReady) return;
  await db.batch([
    db.prepare(`
      CREATE TABLE IF NOT EXISTS quizzes (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        questions_json TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )
    `),
    db.prepare(`
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        quiz_id TEXT,
        quiz_title TEXT NOT NULL,
        room_code TEXT NOT NULL,
        player_count INTEGER NOT NULL DEFAULT 0,
        question_count INTEGER NOT NULL DEFAULT 0,
        results_json TEXT NOT NULL,
        started_at INTEGER NOT NULL,
        ended_at INTEGER NOT NULL
      )
    `),
  ]);

  // Seed one ready-to-play demo quiz if the table is empty
  const countRow = await db.prepare("SELECT COUNT(*) as count FROM quizzes").first<{ count: number }>();
  if ((countRow?.count ?? 0) === 0) {
    const now = Date.now();
    await db
      .prepare(
        `INSERT INTO quizzes (id, title, description, questions_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .bind(
        "sample-general-quiz",
        "Quick Tech & World Trivia",
        "Ready-to-run 5-question sample MCQ quiz. Launch it live or edit it!",
        JSON.stringify(SAMPLE_QUIZ_QUESTIONS),
        now,
        now
      )
      .run();
  }

  dbReady = true;
}

function generateRoomCode(): string {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  const num = 100000 + (arr[0] % 900000);
  return String(num);
}

function rowToQuiz(row: {
  id: string;
  title: string;
  description: string;
  questions_json: string;
  created_at: number;
  updated_at: number;
}): Quiz {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    questions: JSON.parse(row.questions_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (pathname === "/api/health") {
      return json({ ok: true, time: Date.now() });
    }

    // ---- WebSocket route: fast path (no D1 query!) ----
    const wsMatch = pathname.match(/^\/api\/rooms\/(\d{6})\/ws$/);
    if (wsMatch) {
      const code = wsMatch[1];
      const id = env.QUIZ_ROOM.idFromName(code);
      const stub = env.QUIZ_ROOM.get(id);
      const doUrl = new URL(request.url);
      doUrl.pathname = "/ws";
      return stub.fetch(new Request(doUrl.toString(), request));
    }

    // ---- Room metadata check ----
    const roomMetaMatch = pathname.match(/^\/api\/rooms\/(\d{6})$/);
    if (roomMetaMatch && request.method === "GET") {
      const code = roomMetaMatch[1];
      const id = env.QUIZ_ROOM.idFromName(code);
      const stub = env.QUIZ_ROOM.get(id);
      const res = await stub.fetch(new Request("https://room.internal/meta"));
      const data = await res.json();
      return json(data, res.status);
    }

    // Ensure D1 schema & sample quiz are ready for REST endpoints
    try {
      await ensureDbReady(env.DB);
    } catch (err) {
      console.error("DB initialization error:", err);
      return json({ error: "Database initialization failed." }, 500);
    }

    // ---- Create Live Room ----
    if (pathname === "/api/rooms" && request.method === "POST") {
      let body: { quizId?: string; quiz?: CreateQuizInput };
      try {
        body = (await request.json()) as { quizId?: string; quiz?: CreateQuizInput };
      } catch {
        return json({ error: "Invalid JSON body." }, 400);
      }

      let quiz: Quiz | null = null;
      if (body.quizId) {
        const row = await env.DB.prepare(
          "SELECT id, title, description, questions_json, created_at, updated_at FROM quizzes WHERE id = ?"
        )
          .bind(body.quizId)
          .first<{
            id: string;
            title: string;
            description: string;
            questions_json: string;
            created_at: number;
            updated_at: number;
          }>();
        if (!row) {
          return json({ error: "Quiz not found." }, 404);
        }
        quiz = rowToQuiz(row);
      } else if (body.quiz) {
        const err = validateQuizInput(body.quiz);
        if (err) return json({ error: err }, 400);
        const now = Date.now();
        quiz = {
          id: "inline-" + crypto.randomUUID(),
          title: body.quiz.title.trim(),
          description: (body.quiz.description ?? "").trim(),
          questions: body.quiz.questions,
          createdAt: now,
          updatedAt: now,
        };
      } else {
        return json({ error: "Provide quizId or quiz payload." }, 400);
      }

      const hostToken = crypto.randomUUID();

      // Try up to 8 random 6-digit codes to avoid colliding with an active room
      for (let attempt = 0; attempt < 8; attempt++) {
        const code = normalizeRoomCode(generateRoomCode());
        const id = env.QUIZ_ROOM.idFromName(code);
        const stub = env.QUIZ_ROOM.get(id);
        const initRes = await stub.fetch(
          new Request("https://room.internal/init", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ code, hostToken, quiz }),
          })
        );
        if (initRes.ok) {
          return json({ code, hostToken, quizTitle: quiz.title, questionCount: quiz.questions.length }, 201);
        }
      }

      return json({ error: "Could not allocate a unique room code. Try again." }, 503);
    }

    // ---- List Quizzes ----
    if (pathname === "/api/quizzes" && request.method === "GET") {
      const result = await env.DB.prepare(
        "SELECT id, title, description, questions_json, updated_at FROM quizzes ORDER BY updated_at DESC"
      ).all<{
        id: string;
        title: string;
        description: string;
        questions_json: string;
        updated_at: number;
      }>();

      const quizzes: QuizSummary[] = (result.results ?? []).map((row) => {
        let questionCount = 0;
        let isPoll = false;
        try {
          const parsed = JSON.parse(row.questions_json) as Array<{ type?: string }>;
          if (Array.isArray(parsed)) {
            questionCount = parsed.length;
            isPoll = parsed.length > 0 && parsed.every((q) => q?.type === "poll");
          }
        } catch {
          questionCount = 0;
        }
        return {
          id: row.id,
          title: row.title,
          description: row.description,
          questionCount,
          isPoll,
          updatedAt: row.updated_at,
        };
      });

      return json({ quizzes });
    }

    // ---- Create Quiz ----
    if (pathname === "/api/quizzes" && request.method === "POST") {
      let body: CreateQuizInput;
      try {
        body = (await request.json()) as CreateQuizInput;
      } catch {
        return json({ error: "Invalid JSON body." }, 400);
      }

      const error = validateQuizInput(body);
      if (error) return json({ error }, 400);

      const now = Date.now();
      const id = crypto.randomUUID();
      const cleanQuestions = body.questions.map((q, idx) => ({
        ...q,
        id: q.id || `q-${idx + 1}-${crypto.randomUUID().slice(0, 6)}`,
        type: (q.type === "poll" ? "poll" : "mcq") as "mcq" | "poll",
        correctAnswer: q.type === "poll" ? -1 : q.correctAnswer,
        prompt: q.prompt.trim(),
        options: q.options.map((o) => o.trim()),
      }));

      await env.DB.prepare(
        `INSERT INTO quizzes (id, title, description, questions_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
        .bind(id, body.title.trim(), (body.description ?? "").trim(), JSON.stringify(cleanQuestions), now, now)
        .run();

      const created: Quiz = {
        id,
        title: body.title.trim(),
        description: (body.description ?? "").trim(),
        questions: cleanQuestions,
        createdAt: now,
        updatedAt: now,
      };
      return json({ quiz: created }, 201);
    }

    // ---- Get / Update / Delete single quiz ----
    const quizMatch = pathname.match(/^\/api\/quizzes\/([a-zA-Z0-9_-]+)$/);
    if (quizMatch) {
      const quizId = quizMatch[1];

      if (request.method === "GET") {
        const row = await env.DB.prepare(
          "SELECT id, title, description, questions_json, created_at, updated_at FROM quizzes WHERE id = ?"
        )
          .bind(quizId)
          .first<{
            id: string;
            title: string;
            description: string;
            questions_json: string;
            created_at: number;
            updated_at: number;
          }>();
        if (!row) return json({ error: "Quiz not found." }, 404);
        return json({ quiz: rowToQuiz(row) });
      }

      if (request.method === "PUT") {
        let body: CreateQuizInput;
        try {
          body = (await request.json()) as CreateQuizInput;
        } catch {
          return json({ error: "Invalid JSON body." }, 400);
        }
        const error = validateQuizInput(body);
        if (error) return json({ error }, 400);

        const existing = await env.DB.prepare("SELECT created_at FROM quizzes WHERE id = ?")
          .bind(quizId)
          .first<{ created_at: number }>();
        if (!existing) return json({ error: "Quiz not found." }, 404);

        const now = Date.now();
        const cleanQuestions = body.questions.map((q, idx) => ({
          ...q,
          id: q.id || `q-${idx + 1}-${crypto.randomUUID().slice(0, 6)}`,
          type: (q.type === "poll" ? "poll" : "mcq") as "mcq" | "poll",
          correctAnswer: q.type === "poll" ? -1 : q.correctAnswer,
          prompt: q.prompt.trim(),
          options: q.options.map((o) => o.trim()),
        }));

        await env.DB.prepare(
          `UPDATE quizzes SET title = ?, description = ?, questions_json = ?, updated_at = ? WHERE id = ?`
        )
          .bind(body.title.trim(), (body.description ?? "").trim(), JSON.stringify(cleanQuestions), now, quizId)
          .run();

        return json({
          quiz: {
            id: quizId,
            title: body.title.trim(),
            description: (body.description ?? "").trim(),
            questions: cleanQuestions,
            createdAt: existing.created_at,
            updatedAt: now,
          } satisfies Quiz,
        });
      }

      if (request.method === "DELETE") {
        await env.DB.prepare("DELETE FROM quizzes WHERE id = ?").bind(quizId).run();
        return json({ ok: true });
      }
    }

    // ---- List recent sessions ----
    if (pathname === "/api/sessions" && request.method === "GET") {
      const result = await env.DB.prepare(
        `SELECT id, quiz_id, quiz_title, room_code, player_count, question_count, started_at, ended_at
         FROM sessions ORDER BY ended_at DESC LIMIT 30`
      ).all();
      return json({ sessions: result.results ?? [] });
    }

    // ---- Export session CSV ----
    const csvMatch = pathname.match(/^\/api\/sessions\/([a-zA-Z0-9_-]+)\/csv$/);
    if (csvMatch && request.method === "GET") {
      const sessionId = csvMatch[1];
      const row = await env.DB.prepare(
        "SELECT quiz_title, room_code, results_json FROM sessions WHERE id = ?"
      )
        .bind(sessionId)
        .first<{ quiz_title: string; room_code: string; results_json: string }>();

      if (!row) return json({ error: "Session not found." }, 404);

      const standings = JSON.parse(row.results_json) as LeaderboardEntry[];
      const lines = [
        ["Rank", "Name", "Score", "Correct Answers"].join(","),
        ...standings.map((s) =>
          [s.rank, escapeCsvCell(s.name), s.score, s.correctCount].join(",")
        ),
      ];
      const safeTitle = row.quiz_title.replace(/[^a-zA-Z0-9-_]+/g, "-").slice(0, 40) || "quiz";

      return new Response(lines.join("\r\n"), {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${safeTitle}-${row.room_code}.csv"`,
          ...CORS_HEADERS,
        },
      });
    }

    return json({ error: "Not found." }, 404);
  },
};

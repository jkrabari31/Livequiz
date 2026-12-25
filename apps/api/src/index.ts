import {
  SAMPLE_QUIZ_QUESTIONS,
  isPollQuestionType,
  normalizeRoomCode,
  validateQuizInput,
  type AuthUser,
  type CreateQuizInput,
  type LeaderboardEntry,
  type PollSummary,
  type QuestionType,
  type Quiz,
  type QuizQuestion,
  type QuizSummary,
} from "@panquiz/shared";

const VALID_TYPES = new Set<QuestionType>(["mcq", "poll", "word_cloud", "open_text", "rating"]);

function sanitizeQuestionList(questions: QuizQuestion[]): QuizQuestion[] {
  return questions.map((q, idx) => {
    const type: QuestionType = VALID_TYPES.has(q.type) ? q.type : "mcq";
    const isPoll = isPollQuestionType(type);
    return {
      ...q,
      id: q.id || `q-${idx + 1}-${crypto.randomUUID().slice(0, 6)}`,
      type,
      correctAnswer: isPoll ? -1 : q.correctAnswer,
      prompt: q.prompt.trim(),
      options:
        type === "word_cloud" || type === "open_text"
          ? []
          : q.options.map((o) => o.trim()),
    };
  });
}
import {
  extractBearerToken,
  generateSessionToken,
  getSessionExpiry,
  hashPassword,
  isValidEmail,
  normalizeEmail,
  sha256Hex,
  verifyPassword,
} from "./auth";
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
    db.prepare(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        created_at INTEGER NOT NULL
      )
    `),
    db.prepare(`
      CREATE TABLE IF NOT EXISTS auth_sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      )
    `),
  ]);

  // Safely add owner_id column to existing tables if missing
  const quizCols = await db.prepare("PRAGMA table_info(quizzes)").all<{ name: string }>();
  if (!(quizCols.results ?? []).some((c) => c.name === "owner_id")) {
    await db.prepare("ALTER TABLE quizzes ADD COLUMN owner_id TEXT").run();
  }
  const sessionCols = await db.prepare("PRAGMA table_info(sessions)").all<{ name: string }>();
  if (!(sessionCols.results ?? []).some((c) => c.name === "owner_id")) {
    await db.prepare("ALTER TABLE sessions ADD COLUMN owner_id TEXT").run();
  }

  dbReady = true;
}

async function getAuthUser(request: Request, db: D1Database): Promise<AuthUser | null> {
  const token = extractBearerToken(request);
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  const row = await db
    .prepare(
      `SELECT u.id, u.name, u.email, s.expires_at
       FROM auth_sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .bind(tokenHash)
    .first<{ id: string; name: string; email: string; expires_at: number }>();
  if (!row) return null;
  if (row.expires_at < Date.now()) {
    await db.prepare("DELETE FROM auth_sessions WHERE token_hash = ?").bind(tokenHash).run();
    return null;
  }
  return { id: row.id, name: row.name, email: row.email };
}

async function createSessionForUser(db: D1Database, userId: string): Promise<string> {
  const token = generateSessionToken();
  const tokenHash = await sha256Hex(token);
  const now = Date.now();
  await db
    .prepare(
      `INSERT INTO auth_sessions (token_hash, user_id, expires_at, created_at)
       VALUES (?, ?, ?, ?)`
    )
    .bind(tokenHash, userId, getSessionExpiry(), now)
    .run();
  return token;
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

    // ---- Auth Endpoints ----
    if (pathname === "/api/auth/register" && request.method === "POST") {
      let body: { name?: string; email?: string; password?: string };
      try {
        body = (await request.json()) as { name?: string; email?: string; password?: string };
      } catch {
        return json({ error: "Invalid JSON body." }, 400);
      }

      const name = (body.name ?? "").trim();
      const email = normalizeEmail(body.email ?? "");
      const password = body.password ?? "";

      if (name.length < 2 || name.length > 50) {
        return json({ error: "Name must be between 2 and 50 characters." }, 400);
      }
      if (!isValidEmail(email)) {
        return json({ error: "Please enter a valid email address." }, 400);
      }
      if (password.length < 6) {
        return json({ error: "Password must be at least 6 characters." }, 400);
      }

      const existing = await env.DB.prepare("SELECT id FROM users WHERE email = ?")
        .bind(email)
        .first<{ id: string }>();
      if (existing) {
        return json({ error: "An account with this email already exists." }, 409);
      }

      const userCountRow = await env.DB.prepare("SELECT COUNT(*) as count FROM users").first<{
        count: number;
      }>();
      const isFirstUser = (userCountRow?.count ?? 0) === 0;

      const userId = crypto.randomUUID();
      const passwordHash = await hashPassword(password);
      const now = Date.now();

      await env.DB.prepare(
        `INSERT INTO users (id, name, email, password_hash, created_at)
         VALUES (?, ?, ?, ?, ?)`
      )
        .bind(userId, name, email, passwordHash, now)
        .run();

      // Let the very first account claim any pre-existing unowned quizzes
      if (isFirstUser) {
        await env.DB.prepare("UPDATE quizzes SET owner_id = ? WHERE owner_id IS NULL")
          .bind(userId)
          .run();
        await env.DB.prepare("UPDATE sessions SET owner_id = ? WHERE owner_id IS NULL")
          .bind(userId)
          .run();
      }

      // Give every new user a starter sample quiz if they don't have any yet
      const ownedCount = await env.DB.prepare(
        "SELECT COUNT(*) as count FROM quizzes WHERE owner_id = ?"
      )
        .bind(userId)
        .first<{ count: number }>();
      if ((ownedCount?.count ?? 0) === 0) {
        await env.DB.prepare(
          `INSERT INTO quizzes (id, owner_id, title, description, questions_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
          .bind(
            `sample-${userId.slice(0, 8)}`,
            userId,
            "Quick Tech & World Trivia",
            "Ready-to-run 5-question sample quiz. Host it live or edit it!",
            JSON.stringify(SAMPLE_QUIZ_QUESTIONS),
            now,
            now
          )
          .run();
      }

      const token = await createSessionForUser(env.DB, userId);
      const user: AuthUser = { id: userId, name, email };
      return json({ user, token }, 201);
    }

    if (pathname === "/api/auth/login" && request.method === "POST") {
      let body: { email?: string; password?: string };
      try {
        body = (await request.json()) as { email?: string; password?: string };
      } catch {
        return json({ error: "Invalid JSON body." }, 400);
      }

      const email = normalizeEmail(body.email ?? "");
      const password = body.password ?? "";
      if (!isValidEmail(email) || !password) {
        return json({ error: "Email and password are required." }, 400);
      }

      const row = await env.DB.prepare(
        "SELECT id, name, email, password_hash FROM users WHERE email = ?"
      )
        .bind(email)
        .first<{ id: string; name: string; email: string; password_hash: string }>();
      if (!row || !(await verifyPassword(password, row.password_hash))) {
        return json({ error: "Invalid email or password." }, 401);
      }

      const token = await createSessionForUser(env.DB, row.id);
      const user: AuthUser = { id: row.id, name: row.name, email: row.email };
      return json({ user, token });
    }

    if (pathname === "/api/auth/logout" && request.method === "POST") {
      const token = extractBearerToken(request);
      if (token) {
        const tokenHash = await sha256Hex(token);
        await env.DB.prepare("DELETE FROM auth_sessions WHERE token_hash = ?")
          .bind(tokenHash)
          .run();
      }
      return json({ ok: true });
    }

    if (pathname === "/api/auth/me" && request.method === "GET") {
      const user = await getAuthUser(request, env.DB);
      if (!user) return json({ error: "Not authenticated." }, 401);
      return json({ user });
    }

    // ---- All host/creator endpoints below require login ----
    const currentUser = await getAuthUser(request, env.DB);
    if (!currentUser) {
      return json({ error: "Please sign in to continue." }, 401);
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
          "SELECT id, owner_id, title, description, questions_json, created_at, updated_at FROM quizzes WHERE id = ?"
        )
          .bind(body.quizId)
          .first<{
            id: string;
            owner_id: string | null;
            title: string;
            description: string;
            questions_json: string;
            created_at: number;
            updated_at: number;
          }>();
        if (!row) {
          return json({ error: "Quiz not found." }, 404);
        }
        if (row.owner_id !== currentUser.id) {
          return json({ error: "You do not have access to this item." }, 403);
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
            body: JSON.stringify({ code, hostToken, ownerId: currentUser.id, quiz }),
          })
        );
        if (initRes.ok) {
          return json({ code, hostToken, quizTitle: quiz.title, questionCount: quiz.questions.length }, 201);
        }
      }

      return json({ error: "Could not allocate a unique room code. Try again." }, 503);
    }

    // ---- List Quizzes (only owned by currentUser) ----
    if (pathname === "/api/quizzes" && request.method === "GET") {
      const result = await env.DB.prepare(
        "SELECT id, title, description, questions_json, updated_at FROM quizzes WHERE owner_id = ? ORDER BY updated_at DESC"
      )
        .bind(currentUser.id)
        .all<{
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
          const parsed = JSON.parse(row.questions_json) as Array<{ type?: QuestionType }>;
          if (Array.isArray(parsed)) {
            questionCount = parsed.length;
            isPoll =
              parsed.length > 0 &&
              parsed.every((q) => Boolean(q?.type && isPollQuestionType(q.type)));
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
      const cleanQuestions = sanitizeQuestionList(body.questions);

      await env.DB.prepare(
        `INSERT INTO quizzes (id, owner_id, title, description, questions_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          id,
          currentUser.id,
          body.title.trim(),
          (body.description ?? "").trim(),
          JSON.stringify(cleanQuestions),
          now,
          now
        )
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

    // ---- Duplicate Quiz / Poll ----
    const dupMatch = pathname.match(/^\/api\/quizzes\/([a-zA-Z0-9_-]+)\/duplicate$/);
    if (dupMatch && request.method === "POST") {
      const sourceId = dupMatch[1];
      const row = await env.DB.prepare(
        "SELECT id, owner_id, title, description, questions_json FROM quizzes WHERE id = ?"
      )
        .bind(sourceId)
        .first<{
          id: string;
          owner_id: string | null;
          title: string;
          description: string;
          questions_json: string;
        }>();
      if (!row) return json({ error: "Item not found." }, 404);
      if (row.owner_id !== currentUser.id) {
        return json({ error: "You do not have access to this item." }, 403);
      }

      const sourceQuestions = JSON.parse(row.questions_json) as QuizQuestion[];
      const clonedQuestions = sourceQuestions.map((q, idx) => ({
        ...q,
        id: `q-${idx + 1}-${crypto.randomUUID().slice(0, 6)}`,
      }));
      const newId = crypto.randomUUID();
      const newTitle = `${row.title} (Copy)`.slice(0, 120);
      const now = Date.now();

      await env.DB.prepare(
        `INSERT INTO quizzes (id, owner_id, title, description, questions_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(newId, currentUser.id, newTitle, row.description, JSON.stringify(clonedQuestions), now, now)
        .run();

      const isPoll =
        clonedQuestions.length > 0 &&
        clonedQuestions.every((q) => isPollQuestionType(q.type));
      const summary: QuizSummary = {
        id: newId,
        title: newTitle,
        description: row.description,
        questionCount: clonedQuestions.length,
        isPoll,
        updatedAt: now,
      };
      return json({ quiz: summary }, 201);
    }

    // ---- Get / Update / Delete single quiz ----
    const quizMatch = pathname.match(/^\/api\/quizzes\/([a-zA-Z0-9_-]+)$/);
    if (quizMatch) {
      const quizId = quizMatch[1];

      if (request.method === "GET") {
        const row = await env.DB.prepare(
          "SELECT id, owner_id, title, description, questions_json, created_at, updated_at FROM quizzes WHERE id = ?"
        )
          .bind(quizId)
          .first<{
            id: string;
            owner_id: string | null;
            title: string;
            description: string;
            questions_json: string;
            created_at: number;
            updated_at: number;
          }>();
        if (!row) return json({ error: "Quiz not found." }, 404);
        if (row.owner_id !== currentUser.id) {
          return json({ error: "You do not have access to this item." }, 403);
        }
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

        const existing = await env.DB.prepare(
          "SELECT owner_id, created_at FROM quizzes WHERE id = ?"
        )
          .bind(quizId)
          .first<{ owner_id: string | null; created_at: number }>();
        if (!existing) return json({ error: "Quiz not found." }, 404);
        if (existing.owner_id !== currentUser.id) {
          return json({ error: "You do not have access to this item." }, 403);
        }

        const now = Date.now();
        const cleanQuestions = sanitizeQuestionList(body.questions);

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
        await env.DB.prepare("DELETE FROM quizzes WHERE id = ? AND owner_id = ?")
          .bind(quizId, currentUser.id)
          .run();
        return json({ ok: true });
      }
    }

    // ---- List recent sessions ----
    if (pathname === "/api/sessions" && request.method === "GET") {
      const result = await env.DB.prepare(
        `SELECT id, quiz_id, quiz_title, room_code, player_count, question_count, results_json, started_at, ended_at
         FROM sessions WHERE owner_id = ? ORDER BY ended_at DESC LIMIT 50`
      )
        .bind(currentUser.id)
        .all<{
          id: string;
          quiz_id: string | null;
          quiz_title: string;
          room_code: string;
          player_count: number;
          question_count: number;
          results_json: string;
          started_at: number;
          ended_at: number;
        }>();

      const sessions = (result.results ?? []).map((row) => {
        let isPoll = false;
        try {
          const parsed = JSON.parse(row.results_json) as { kind?: string };
          isPoll = !Array.isArray(parsed) && parsed?.kind === "poll";
        } catch {
          isPoll = false;
        }
        return {
          id: row.id,
          quiz_id: row.quiz_id,
          quiz_title: row.quiz_title,
          room_code: row.room_code,
          player_count: row.player_count,
          question_count: row.question_count,
          started_at: row.started_at,
          ended_at: row.ended_at,
          is_poll: isPoll,
        };
      });
      return json({ sessions });
    }

    // ---- Export session CSV (Quiz standings OR anonymous Poll results) ----
    const csvMatch = pathname.match(/^\/api\/sessions\/([a-zA-Z0-9_-]+)\/csv$/);
    if (csvMatch && request.method === "GET") {
      const sessionId = csvMatch[1];
      const row = await env.DB.prepare(
        "SELECT owner_id, quiz_title, room_code, results_json FROM sessions WHERE id = ?"
      )
        .bind(sessionId)
        .first<{ owner_id: string | null; quiz_title: string; room_code: string; results_json: string }>();

      if (!row) return json({ error: "Session not found." }, 404);
      if (row.owner_id !== currentUser.id) {
        return json({ error: "You do not have access to this session." }, 403);
      }

      const parsed = JSON.parse(row.results_json) as
        | LeaderboardEntry[]
        | { kind: "poll"; pollSummaries: PollSummary[] };
      const lines: string[] = [];

      if (!Array.isArray(parsed) && parsed?.kind === "poll") {
        lines.push(["Question", "Type", "Response / Option", "Count", "Percentage / Info"].join(","));
        for (const poll of parsed.pollSummaries ?? []) {
          const pType = poll.questionType ?? "poll";
          if (pType === "word_cloud") {
            for (const wc of poll.wordCounts ?? []) {
              lines.push([escapeCsvCell(poll.prompt), "Word Cloud", escapeCsvCell(wc.word), wc.count, ""].join(","));
            }
          } else if (pType === "open_text") {
            for (const txt of poll.textResponses ?? []) {
              lines.push([escapeCsvCell(poll.prompt), "Open Text", escapeCsvCell(txt), 1, ""].join(","));
            }
          } else if (pType === "rating") {
            const avg = poll.averageRating ?? 0;
            const scale = poll.scaleMax ?? poll.options.length;
            poll.options.forEach((opt, idx) => {
              const votes = poll.counts[idx] ?? 0;
              const pct = poll.totalVotes > 0 ? Math.round((votes / poll.totalVotes) * 100) : 0;
              lines.push(
                [escapeCsvCell(poll.prompt), `Rating 1-${scale}`, escapeCsvCell(opt), votes, `${pct}% (Avg: ${avg}/${scale})`].join(",")
              );
            });
          } else {
            const maxVotes = Math.max(0, ...poll.counts);
            poll.options.forEach((opt, idx) => {
              const votes = poll.counts[idx] ?? 0;
              const pct = poll.totalVotes > 0 ? Math.round((votes / poll.totalVotes) * 100) : 0;
              const win = maxVotes > 0 && votes === maxVotes ? "Winner" : "";
              lines.push([escapeCsvCell(poll.prompt), "Poll", escapeCsvCell(opt), votes, `${pct}% ${win}`.trim()].join(","));
            });
          }
        }
      } else {
        const standings = Array.isArray(parsed) ? parsed : [];
        lines.push(["Rank", "Name", "Score", "Correct Answers"].join(","));
        for (const s of standings) {
          lines.push([s.rank, escapeCsvCell(s.name), s.score, s.correctCount].join(","));
        }
      }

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

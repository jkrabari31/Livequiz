import { DurableObject } from "cloudflare:workers";
import {
  REACTION_EMOJIS,
  calculateScore,
  getRatingScaleMax,
  isPollQuestionType,
  isValidPlayerName,
  sanitizePlayerName,
  toPublicQuestion,
  type ClientToServerMessage,
  type HostState,
  type LeaderboardEntry,
  type PlayerReveal,
  type PlayerState,
  type PlayerSummary,
  type PollSummary,
  type Quiz,
  type QuizQuestion,
  type ReactionEmoji,
  type RevealData,
  type RoomPhase,
  type ServerToClientMessage,
  type WordCountEntry,
} from "@panquiz/shared";
import type { Env, SocketAttachment } from "./types";

interface StoredPlayer {
  id: string;
  name: string;
  score: number;
  correctCount: number;
  answeredCount: number;
  streak: number;
  lastDelta: number;
  lastReveal: PlayerReveal | null;
}

interface AnswerRecord {
  optionIndex: number;
  text?: string;
  answeredAt: number;
}

interface PersistedRoomState {
  initialized: boolean;
  code: string;
  sessionId: string;
  ownerId?: string | null;
  quizId: string | null;
  quizTitle: string;
  hostToken: string;
  questions: QuizQuestion[];
  phase: RoomPhase;
  questionIndex: number;
  startedAt: number | null;
  endTime: number | null;
  sessionStartedAt: number;
  showLiveBars: boolean;
  players: Record<string, StoredPlayer>;
  /** Answers for the currently active question only: playerId -> AnswerRecord */
  currentAnswers: Record<string, AnswerRecord>;
  reveal: RevealData | null;
  finalStandings: LeaderboardEntry[];
  pollSummaries?: PollSummary[];
  resultsSaved: boolean;
}

const STORAGE_KEY = "room_state_v1";
const HOST_PROGRESS_THROTTLE_MS = 250;

export class QuizRoom extends DurableObject<Env> {
  private room: PersistedRoomState | null = null;
  private progressTimer: number | null = null;
  private earlyRevealTimer: number | null = null;
  private persistScheduled = false;
  private lastReactionAt = new Map<string, number>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
  }

  private async ensureLoaded(): Promise<PersistedRoomState | null> {
    if (this.room) return this.room;
    const saved = await this.ctx.storage.get<PersistedRoomState>(STORAGE_KEY);
    if (saved) {
      this.room = saved;
    }
    return this.room;
  }

  private async saveNow(): Promise<void> {
    if (!this.room) return;
    await this.ctx.storage.put(STORAGE_KEY, this.room);
  }

  private scheduleSave(): void {
    if (this.persistScheduled || !this.room) return;
    this.persistScheduled = true;
    queueMicrotask(() => {
      this.persistScheduled = false;
      if (this.room) {
        void this.ctx.storage.put(STORAGE_KEY, this.room);
      }
    });
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "POST" && url.pathname === "/init") {
      const body = (await request.json()) as {
        code: string;
        hostToken: string;
        ownerId?: string | null;
        quiz: Quiz;
      };
      const existing = await this.ensureLoaded();
      if (existing && existing.phase !== "ended") {
        return Response.json({ error: "Room code already in use" }, { status: 409 });
      }
      const now = Date.now();
      this.room = {
        initialized: true,
        code: body.code,
        sessionId: crypto.randomUUID(),
        ownerId: body.ownerId ?? null,
        quizId: body.quiz.id,
        quizTitle: body.quiz.title,
        hostToken: body.hostToken,
        questions: body.quiz.questions,
        phase: "lobby",
        questionIndex: -1,
        startedAt: null,
        endTime: null,
        sessionStartedAt: now,
        showLiveBars: false,
        players: {},
        currentAnswers: {},
        reveal: null,
        finalStandings: [],
        pollSummaries: [],
        resultsSaved: false,
      };
      await this.ctx.storage.deleteAlarm();
      await this.saveNow();
      return Response.json({ ok: true, code: this.room.code, sessionId: this.room.sessionId });
    }

    if (request.method === "GET" && url.pathname === "/meta") {
      const room = await this.ensureLoaded();
      if (!room) {
        return Response.json({ error: "Room not found" }, { status: 404 });
      }
      return Response.json({
        code: room.code,
        quizTitle: room.quizTitle,
        phase: room.phase,
        playerCount: Object.keys(room.players).length,
        questionCount: room.questions.length,
      });
    }

    if (url.pathname === "/ws") {
      const room = await this.ensureLoaded();
      if (!room) {
        return new Response("Room not found", { status: 404 });
      }
      const upgradeHeader = request.headers.get("Upgrade");
      if (upgradeHeader !== "websocket") {
        return new Response("Expected WebSocket upgrade", { status: 426 });
      }

      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);

      const attachment: SocketAttachment = { role: "pending" };
      this.ctx.acceptWebSocket(server, ["pending"]);
      server.serializeAttachment(attachment);

      return new Response(null, {
        status: 101,
        webSocket: client,
      });
    }

    return new Response("Not found", { status: 404 });
  }

  async webSocketMessage(ws: WebSocket, rawMessage: string | ArrayBuffer): Promise<void> {
    const room = await this.ensureLoaded();
    if (!room) {
      this.send(ws, { type: "ERROR", message: "Room not found." });
      return;
    }

    let msg: ClientToServerMessage;
    try {
      const text = typeof rawMessage === "string" ? rawMessage : new TextDecoder().decode(rawMessage);
      msg = JSON.parse(text) as ClientToServerMessage;
    } catch {
      this.send(ws, { type: "ERROR", message: "Invalid message format." });
      return;
    }

    if (msg.type === "PING") {
      this.send(ws, { type: "PONG", clientTime: msg.clientTime, serverTime: Date.now() });
      return;
    }

    const attachment = (ws.deserializeAttachment() as SocketAttachment | null) ?? { role: "pending" };

    if (msg.type === "HOST_AUTH") {
      if (msg.hostToken !== room.hostToken) {
        this.send(ws, { type: "ERROR", message: "Invalid host token." });
        ws.close(1008, "Unauthorized");
        return;
      }
      const updated: SocketAttachment = { role: "host" };
      ws.serializeAttachment(updated);
      this.send(ws, { type: "HOST_STATE", state: this.buildHostState(room) });
      return;
    }

    if (msg.type === "PLAYER_JOIN") {
      if (!msg.playerId || typeof msg.playerId !== "string" || msg.playerId.length < 4) {
        this.send(ws, { type: "ERROR", message: "Invalid player session." });
        return;
      }
      if (!isValidPlayerName(msg.name)) {
        this.send(ws, { type: "ERROR", message: "Name must be between 2 and 24 characters." });
        return;
      }

      const cleanName = sanitizePlayerName(msg.name);

      // Disconnect any stale socket belonging to this same playerId
      for (const existingWs of this.ctx.getWebSockets()) {
        if (existingWs === ws) continue;
        const a = existingWs.deserializeAttachment() as SocketAttachment | null;
        if (a?.role === "player" && a.playerId === msg.playerId) {
          try {
            existingWs.close(1000, "Replaced by new connection");
          } catch {
            // ignore
          }
        }
      }

      let player = room.players[msg.playerId];
      if (!player) {
        if (room.phase === "ended") {
          this.send(ws, { type: "ERROR", message: "This quiz has already ended." });
          return;
        }
        player = {
          id: msg.playerId,
          name: cleanName,
          score: 0,
          correctCount: 0,
          answeredCount: 0,
          streak: 0,
          lastDelta: 0,
          lastReveal: null,
        };
        room.players[msg.playerId] = player;
      } else {
        // Update display name if player rejoined before answering
        player.name = cleanName;
      }

      const updated: SocketAttachment = {
        role: "player",
        playerId: player.id,
        name: player.name,
      };
      ws.serializeAttachment(updated);
      this.scheduleSave();

      this.send(ws, { type: "PLAYER_STATE", state: this.buildPlayerState(room, player) });
      this.broadcastPlayersUpdated(room);
      return;
    }

    // ---- Host-only actions ----
    if (attachment.role === "host") {
      switch (msg.type) {
        case "START_QUIZ": {
          if (room.phase === "lobby" && room.questions.length > 0) {
            await this.startQuestion(room, 0);
          }
          return;
        }
        case "NEXT_QUESTION": {
          const nextIdx = room.questionIndex + 1;
          if (nextIdx < room.questions.length) {
            await this.startQuestion(room, nextIdx);
          } else {
            await this.endQuiz(room);
          }
          return;
        }
        case "REVEAL_NOW": {
          if (room.phase === "question") {
            await this.revealCurrentQuestion(room);
          }
          return;
        }
        case "SHOW_LEADERBOARD": {
          if (room.phase === "reveal") {
            room.phase = "leaderboard";
            await this.saveNow();
            const leaderboard = this.computeLeaderboard(room).slice(0, 10);
            this.broadcastAll({
              type: "LEADERBOARD",
              leaderboard,
              questionIndex: room.questionIndex,
              totalQuestions: room.questions.length,
            });
          }
          return;
        }
        case "END_QUIZ": {
          if (room.phase !== "ended") {
            await this.endQuiz(room);
          }
          return;
        }
        case "SET_LIVE_BARS": {
          room.showLiveBars = Boolean(msg.enabled);
          this.scheduleSave();
          this.sendHostProgressImmediate(room);
          return;
        }
        case "KICK_PLAYER": {
          const targetId = msg.playerId;
          if (room.players[targetId]) {
            delete room.players[targetId];
            delete room.currentAnswers[targetId];
            for (const clientWs of this.ctx.getWebSockets()) {
              const a = clientWs.deserializeAttachment() as SocketAttachment | null;
              if (a?.role === "player" && a.playerId === targetId) {
                this.send(clientWs, { type: "KICKED", reason: "Removed by host." });
                try {
                  clientWs.close(1000, "Kicked");
                } catch {
                  // ignore
                }
              }
            }
            this.scheduleSave();
            this.broadcastPlayersUpdated(room);
            if (room.phase === "question") {
              this.scheduleHostProgress(room);
            }
          }
          return;
        }
        default:
          return;
      }
    }

    // ---- Player actions ----
    if (attachment.role === "player" && attachment.playerId) {
      if (msg.type === "SEND_REACTION") {
        // Allow reactions in lobby, reveal, leaderboard, and ended (keep focus during active questions)
        if (room.phase === "question") return;
        if (!REACTION_EMOJIS.includes(msg.emoji as ReactionEmoji)) return;
        const now = Date.now();
        const prev = this.lastReactionAt.get(attachment.playerId) ?? 0;
        if (now - prev < 350) return; // gentle anti-spam cooldown
        this.lastReactionAt.set(attachment.playerId, now);
        this.sendToHosts({
          type: "EMOJI_REACTION",
          id: `${now}-${Math.random().toString(36).slice(2, 6)}`,
          emoji: msg.emoji,
        });
        return;
      }

      if (msg.type === "SUBMIT_TEXT") {
        if (room.phase !== "question") return;
        const currentQ = room.questions[room.questionIndex];
        if (!currentQ || msg.questionId !== currentQ.id) return;
        if (currentQ.type !== "word_cloud" && currentQ.type !== "open_text") return;
        if (room.endTime && Date.now() > room.endTime + 250) return;
        if (room.currentAnswers[attachment.playerId]) return;

        const maxLen = currentQ.type === "word_cloud" ? 25 : 200;
        const cleaned = (msg.text ?? "").trim().replace(/\s+/g, " ").slice(0, maxLen);
        if (!cleaned) return;

        const now = Date.now();
        room.currentAnswers[attachment.playerId] = {
          optionIndex: -1,
          text: cleaned,
          answeredAt: Math.min(now, room.endTime ?? now),
        };
        this.scheduleSave();

        this.send(ws, {
          type: "ANSWER_LOCKED",
          questionId: currentQ.id,
          optionIndex: -1,
          text: cleaned,
        });

        this.scheduleHostProgress(room);

        const connectedPlayerIds = this.getConnectedPlayerIds();
        if (connectedPlayerIds.size > 0) {
          let allAnswered = true;
          for (const pid of connectedPlayerIds) {
            if (!room.currentAnswers[pid]) {
              allAnswered = false;
              break;
            }
          }
          if (allAnswered && this.earlyRevealTimer === null) {
            this.earlyRevealTimer = setTimeout(() => {
              this.earlyRevealTimer = null;
              if (this.room && this.room.phase === "question") {
                void this.revealCurrentQuestion(this.room);
              }
            }, 450) as unknown as number;
          }
        }
        return;
      }

      if (msg.type === "SUBMIT_ANSWER") {
        if (room.phase !== "question") return;
        const currentQ = room.questions[room.questionIndex];
        if (!currentQ || msg.questionId !== currentQ.id) return;
        if (room.endTime && Date.now() > room.endTime + 250) {
          // Slight 250ms network grace window
          return;
        }
        if (msg.optionIndex < 0 || msg.optionIndex >= currentQ.options.length) return;
        if (room.currentAnswers[attachment.playerId]) {
          // Already answered this question
          return;
        }

        const now = Date.now();
        room.currentAnswers[attachment.playerId] = {
          optionIndex: msg.optionIndex,
          answeredAt: Math.min(now, room.endTime ?? now),
        };
        this.scheduleSave();

        // Acknowledge lock-in immediately (NO correct/wrong spoiler until timer ends!)
        this.send(ws, {
          type: "ANSWER_LOCKED",
          questionId: currentQ.id,
          optionIndex: msg.optionIndex,
        });

        // Throttled live update to host
        this.scheduleHostProgress(room);

        // If every connected player has answered, finish early after a short beat
        const connectedPlayerIds = this.getConnectedPlayerIds();
        if (connectedPlayerIds.size > 0) {
          let allAnswered = true;
          for (const pid of connectedPlayerIds) {
            if (!room.currentAnswers[pid]) {
              allAnswered = false;
              break;
            }
          }
          if (allAnswered && this.earlyRevealTimer === null) {
            this.earlyRevealTimer = setTimeout(() => {
              this.earlyRevealTimer = null;
              if (this.room && this.room.phase === "question") {
                void this.revealCurrentQuestion(this.room);
              }
            }, 450) as unknown as number;
          }
        }
      }
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    const attachment = ws.deserializeAttachment() as SocketAttachment | null;
    if (attachment?.role === "player") {
      const room = await this.ensureLoaded();
      if (room) {
        this.broadcastPlayersUpdated(room);
      }
    }
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    const attachment = ws.deserializeAttachment() as SocketAttachment | null;
    if (attachment?.role === "player") {
      const room = await this.ensureLoaded();
      if (room) {
        this.broadcastPlayersUpdated(room);
      }
    }
  }

  async alarm(): Promise<void> {
    const room = await this.ensureLoaded();
    if (!room) return;
    if (room.phase === "question") {
      await this.revealCurrentQuestion(room);
    }
  }

  private async startQuestion(room: PersistedRoomState, index: number): Promise<void> {
    if (this.earlyRevealTimer !== null) {
      clearTimeout(this.earlyRevealTimer);
      this.earlyRevealTimer = null;
    }
    const q = room.questions[index];
    if (!q) return;

    const now = Date.now();
    const endTime = now + q.timeLimitSec * 1000;

    room.phase = "question";
    room.questionIndex = index;
    room.startedAt = now;
    room.endTime = endTime;
    room.currentAnswers = {};
    room.reveal = null;

    await this.ctx.storage.setAlarm(endTime);
    await this.saveNow();

    const publicQ = toPublicQuestion(q);
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment() as SocketAttachment | null;
      if (a?.role === "host") {
        this.send(ws, {
          type: "HOST_QUESTION_STARTED",
          questionIndex: index,
          totalQuestions: room.questions.length,
          question: q,
          startedAt: now,
          endTime,
          serverTime: now,
        });
      } else if (a?.role === "player") {
        this.send(ws, {
          type: "QUESTION_STARTED",
          questionIndex: index,
          totalQuestions: room.questions.length,
          question: publicQ,
          startedAt: now,
          endTime,
          serverTime: now,
        });
      }
    }
  }

  private async revealCurrentQuestion(room: PersistedRoomState): Promise<void> {
    if (room.phase !== "question") return;
    if (this.earlyRevealTimer !== null) {
      clearTimeout(this.earlyRevealTimer);
      this.earlyRevealTimer = null;
    }
    if (this.progressTimer !== null) {
      clearTimeout(this.progressTimer);
      this.progressTimer = null;
    }
    await this.ctx.storage.deleteAlarm();

    const q = room.questions[room.questionIndex];
    if (!q) return;

    const isPoll = isPollQuestionType(q.type);
    const isWordCloud = q.type === "word_cloud";
    const isOpenText = q.type === "open_text";
    const isRating = q.type === "rating";
    const startedAt = room.startedAt ?? Date.now();
    const endTime = room.endTime ?? startedAt + q.timeLimitSec * 1000;
    const counts = new Array(Math.max(0, q.options.length)).fill(0) as number[];
    let totalAnswered = 0;

    // Reset lastDelta for everyone before grading this question
    for (const player of Object.values(room.players)) {
      player.lastDelta = 0;
    }

    // Grade every player in memory (<1ms for 300+ players)
    for (const [playerId, player] of Object.entries(room.players)) {
      const ans = room.currentAnswers[playerId];
      if (!ans) {
        if (!isPoll) player.streak = 0;
        continue;
      }
      totalAnswered++;
      if (!isWordCloud && !isOpenText && ans.optionIndex >= 0 && ans.optionIndex < counts.length) {
        counts[ans.optionIndex]++;
      }
      if (isPoll) {
        // Polls have no right answer: record participation without affecting score or streak
        continue;
      }
      const isCorrect = ans.optionIndex === q.correctAnswer;
      const earned = calculateScore(isCorrect, q.points, startedAt, endTime, ans.answeredAt);
      player.answeredCount += 1;
      player.lastDelta = earned;
      if (isCorrect) {
        player.correctCount += 1;
        player.streak += 1;
        player.score += earned;
      } else {
        player.streak = 0;
      }
    }

    const wordCounts = isWordCloud ? this.computeWordCounts(room) : undefined;
    const textResponses = isOpenText ? this.computeTextResponses(room) : undefined;
    let averageRating: number | undefined;
    if (isRating) {
      let sum = 0;
      let total = 0;
      counts.forEach((c, idx) => {
        sum += c * (idx + 1);
        total += c;
      });
      averageRating = total > 0 ? Math.round((sum / total) * 10) / 10 : 0;
    }

    const totalPlayers = Object.keys(room.players).length;
    const correctCount = isPoll ? 0 : (counts[q.correctAnswer] ?? 0);
    const correctPct =
      !isPoll && totalAnswered > 0 ? Math.round((correctCount / totalAnswered) * 100) : 0;

    const leaderboardAll = this.computeLeaderboard(room);
    const rankMap = new Map<string, number>();
    for (const entry of leaderboardAll) {
      rankMap.set(entry.playerId, entry.rank);
    }

    const reveal: RevealData = {
      questionId: q.id,
      questionType: q.type,
      correctOption: isPoll ? -1 : q.correctAnswer,
      counts,
      totalAnswered,
      totalPlayers,
      correctPct,
      ...(wordCounts ? { wordCounts } : {}),
      ...(textResponses ? { textResponses } : {}),
      ...(averageRating !== undefined ? { averageRating } : {}),
    };

    room.phase = "reveal";
    room.reveal = reveal;

    if (isPoll) {
      const summaries = room.pollSummaries ?? [];
      const existingIdx = summaries.findIndex((s) => s.questionId === q.id);
      const summary: PollSummary = {
        questionId: q.id,
        questionType: q.type,
        prompt: q.prompt,
        options: q.options,
        counts,
        totalVotes: totalAnswered,
        ...(wordCounts ? { wordCounts } : {}),
        ...(textResponses ? { textResponses } : {}),
        ...(averageRating !== undefined ? { averageRating, scaleMax: getRatingScaleMax(q) } : {}),
      };
      if (existingIdx >= 0) {
        summaries[existingIdx] = summary;
      } else {
        summaries.push(summary);
      }
      room.pollSummaries = summaries;
    }

    // Cache each player's personal reveal so reconnects show the right feedback
    for (const player of Object.values(room.players)) {
      const ans = room.currentAnswers[player.id];
      const isCorrect = !isPoll && ans ? ans.optionIndex === q.correctAnswer : false;
      player.lastReveal = {
        questionId: q.id,
        questionType: q.type,
        selectedOption: ans ? ans.optionIndex : null,
        correctOption: isPoll ? -1 : q.correctAnswer,
        isCorrect,
        pointsEarned: isPoll ? 0 : player.lastDelta,
        totalScore: player.score,
        rank: rankMap.get(player.id) ?? totalPlayers,
        totalPlayers,
        streak: player.streak,
        ...(isPoll
          ? {
              counts,
              totalAnswered,
              ...(ans?.text ? { submittedText: ans.text } : {}),
              ...(wordCounts ? { wordCounts: wordCounts.slice(0, 20) } : {}),
              ...(averageRating !== undefined ? { averageRating } : {}),
            }
          : {}),
      };
    }

    await this.saveNow();

    // Send personalized result to every player socket + aggregate chart to host
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment() as SocketAttachment | null;
      if (a?.role === "host") {
        this.send(ws, {
          type: "HOST_REVEAL",
          reveal,
          leaderboard: leaderboardAll.slice(0, 10),
        });
      } else if (a?.role === "player" && a.playerId) {
        const player = room.players[a.playerId];
        if (player?.lastReveal) {
          this.send(ws, { type: "PLAYER_REVEAL", reveal: player.lastReveal });
        }
      }
    }
  }

  private async endQuiz(room: PersistedRoomState): Promise<void> {
    if (this.earlyRevealTimer !== null) {
      clearTimeout(this.earlyRevealTimer);
      this.earlyRevealTimer = null;
    }
    if (this.progressTimer !== null) {
      clearTimeout(this.progressTimer);
      this.progressTimer = null;
    }
    await this.ctx.storage.deleteAlarm();

    const standings = this.computeLeaderboard(room);
    room.phase = "ended";
    room.finalStandings = standings;

    const isPollOnly =
      room.questions.length > 0 && room.questions.every((q) => isPollQuestionType(q.type));
    const pollSummaries = room.pollSummaries ?? [];

    // Persist session summary to D1 once
    if (!room.resultsSaved) {
      room.resultsSaved = true;
      try {
        const resultsPayload = isPollOnly
          ? JSON.stringify({ kind: "poll", pollSummaries })
          : JSON.stringify(standings);
        await this.env.DB.prepare(
          `INSERT INTO sessions (id, owner_id, quiz_id, quiz_title, room_code, player_count, question_count, results_json, started_at, ended_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
          .bind(
            room.sessionId,
            room.ownerId ?? null,
            room.quizId,
            room.quizTitle,
            room.code,
            standings.length,
            room.questions.length,
            resultsPayload,
            room.sessionStartedAt,
            Date.now()
          )
          .run();
      } catch (err) {
        console.error("Failed to save session results to D1:", err);
      }
    }

    await this.saveNow();

    const rankMap = new Map<string, number>();
    for (const entry of standings) {
      rankMap.set(entry.playerId, entry.rank);
    }

    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment() as SocketAttachment | null;
      if (a?.role === "host") {
        this.send(ws, {
          type: "QUIZ_ENDED",
          finalStandings: standings,
          sessionId: room.sessionId,
          isPollOnly,
          pollSummaries,
        });
      } else if (a?.role === "player" && a.playerId) {
        const player = room.players[a.playerId];
        if (player) {
          this.send(ws, {
            type: "PLAYER_ENDED",
            rank: rankMap.get(player.id) ?? standings.length,
            totalScore: player.score,
            correctCount: player.correctCount,
            totalQuestions: room.questions.length,
            totalPlayers: standings.length,
            isPollOnly,
          });
        }
      }
    }
  }

  private scheduleHostProgress(room: PersistedRoomState): void {
    if (this.progressTimer !== null) return;
    this.progressTimer = setTimeout(() => {
      this.progressTimer = null;
      if (this.room && this.room.phase === "question") {
        this.sendHostProgressImmediate(this.room);
      }
    }, HOST_PROGRESS_THROTTLE_MS) as unknown as number;
  }

  private sendHostProgressImmediate(room: PersistedRoomState): void {
    const q = room.questions[room.questionIndex];
    const totalPlayers = Object.keys(room.players).length;
    const connectedCount = this.getConnectedPlayerIds().size;
    const answeredCount = Object.keys(room.currentAnswers).length;
    const isWordCloud = q?.type === "word_cloud";
    const isOpenText = q?.type === "open_text";
    const liveCounts =
      room.showLiveBars && q && !isWordCloud && !isOpenText
        ? this.computeCurrentCounts(room, q.options.length)
        : null;
    const liveWords = room.showLiveBars && isWordCloud ? this.computeWordCounts(room) : null;
    const liveTexts = room.showLiveBars && isOpenText ? this.computeTextResponses(room) : null;

    this.sendToHosts({
      type: "PROGRESS",
      answeredCount,
      totalPlayers,
      connectedCount,
      liveCounts,
      liveWords,
      liveTexts,
    });
  }

  private computeWordCounts(room: PersistedRoomState): WordCountEntry[] {
    const freq = new Map<string, number>();
    for (const ans of Object.values(room.currentAnswers)) {
      if (!ans.text) continue;
      const key = ans.text.trim().toLowerCase().replace(/\s+/g, " ");
      if (!key) continue;
      freq.set(key, (freq.get(key) ?? 0) + 1);
    }
    return Array.from(freq.entries())
      .map(([word, count]) => ({ word, count }))
      .sort((a, b) => b.count - a.count || a.word.localeCompare(b.word))
      .slice(0, 60);
  }

  private computeTextResponses(room: PersistedRoomState): string[] {
    return Object.values(room.currentAnswers)
      .filter((ans) => Boolean(ans.text && ans.text.trim()))
      .sort((a, b) => b.answeredAt - a.answeredAt)
      .slice(0, 200)
      .map((ans) => ans.text!.trim());
  }

  private computeCurrentCounts(room: PersistedRoomState, optionLen: number): number[] {
    const counts = new Array(optionLen).fill(0) as number[];
    for (const ans of Object.values(room.currentAnswers)) {
      if (ans.optionIndex >= 0 && ans.optionIndex < optionLen) {
        counts[ans.optionIndex]++;
      }
    }
    return counts;
  }

  private computeLeaderboard(room: PersistedRoomState): LeaderboardEntry[] {
    const list = Object.values(room.players).sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.correctCount !== a.correctCount) return b.correctCount - a.correctCount;
      return a.name.localeCompare(b.name);
    });

    return list.map((p, idx) => ({
      playerId: p.id,
      name: p.name,
      score: p.score,
      correctCount: p.correctCount,
      rank: idx + 1,
      lastDelta: p.lastDelta,
      streak: p.streak,
    }));
  }

  private getConnectedPlayerIds(): Set<string> {
    const ids = new Set<string>();
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment() as SocketAttachment | null;
      if (a?.role === "player" && a.playerId) {
        ids.add(a.playerId);
      }
    }
    return ids;
  }

  private buildPlayerSummaries(room: PersistedRoomState): {
    players: PlayerSummary[];
    connectedCount: number;
  } {
    const connectedIds = this.getConnectedPlayerIds();
    const players: PlayerSummary[] = Object.values(room.players)
      .map((p) => ({
        id: p.id,
        name: p.name,
        connected: connectedIds.has(p.id),
        score: p.score,
        correctCount: p.correctCount,
        answeredCount: p.answeredCount,
        streak: p.streak,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));

    return { players, connectedCount: connectedIds.size };
  }

  private buildHostState(room: PersistedRoomState): HostState {
    const q = room.questionIndex >= 0 ? room.questions[room.questionIndex] ?? null : null;
    const { players, connectedCount } = this.buildPlayerSummaries(room);
    const liveCounts =
      room.phase === "question" &&
      room.showLiveBars &&
      q &&
      q.type !== "word_cloud" &&
      q.type !== "open_text"
        ? this.computeCurrentCounts(room, q.options.length)
        : null;
    const liveWords =
      room.phase === "question" && room.showLiveBars && q?.type === "word_cloud"
        ? this.computeWordCounts(room)
        : null;
    const liveTexts =
      room.phase === "question" && room.showLiveBars && q?.type === "open_text"
        ? this.computeTextResponses(room)
        : null;

    const isPollOnly =
      room.questions.length > 0 && room.questions.every((item) => isPollQuestionType(item.type));

    return {
      code: room.code,
      sessionId: room.sessionId,
      quizTitle: room.quizTitle,
      isPollOnly,
      phase: room.phase,
      questionIndex: room.questionIndex,
      totalQuestions: room.questions.length,
      currentQuestion: q,
      startedAt: room.startedAt,
      endTime: room.endTime,
      serverTime: Date.now(),
      players,
      answeredCount: Object.keys(room.currentAnswers).length,
      connectedCount,
      showLiveBars: room.showLiveBars,
      liveCounts,
      liveWords,
      liveTexts,
      reveal: room.reveal,
      leaderboard: this.computeLeaderboard(room).slice(0, 10),
      finalStandings: room.finalStandings,
      pollSummaries: room.pollSummaries ?? [],
    };
  }

  private buildPlayerState(room: PersistedRoomState, player: StoredPlayer): PlayerState {
    const q = room.questionIndex >= 0 ? room.questions[room.questionIndex] ?? null : null;
    const leaderboard = this.computeLeaderboard(room);
    const rank = leaderboard.find((e) => e.playerId === player.id)?.rank ?? leaderboard.length;
    const lockedRecord = room.currentAnswers[player.id];
    const locked = lockedRecord ? lockedRecord.optionIndex : null;
    const lockedText = lockedRecord?.text ?? null;

    const isPollOnly =
      room.questions.length > 0 && room.questions.every((item) => isPollQuestionType(item.type));

    return {
      code: room.code,
      quizTitle: room.quizTitle,
      isPollOnly,
      phase: room.phase,
      playerId: player.id,
      name: player.name,
      score: player.score,
      correctCount: player.correctCount,
      answeredCount: player.answeredCount,
      streak: player.streak,
      rank,
      totalPlayers: leaderboard.length,
      questionIndex: room.questionIndex,
      totalQuestions: room.questions.length,
      currentQuestion: q ? toPublicQuestion(q) : null,
      startedAt: room.startedAt,
      endTime: room.endTime,
      serverTime: Date.now(),
      lockedOption: locked,
      lockedText,
      lastReveal: player.lastReveal,
    };
  }

  private broadcastPlayersUpdated(room: PersistedRoomState): void {
    const { players, connectedCount } = this.buildPlayerSummaries(room);
    this.sendToHosts({
      type: "PLAYERS_UPDATED",
      players,
      connectedCount,
    });
  }

  private sendToHosts(msg: ServerToClientMessage): void {
    const raw = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment() as SocketAttachment | null;
      if (a?.role === "host") {
        try {
          ws.send(raw);
        } catch {
          // ignore closed socket
        }
      }
    }
  }

  private broadcastAll(msg: ServerToClientMessage): void {
    const raw = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment() as SocketAttachment | null;
      if (a?.role === "host" || a?.role === "player") {
        try {
          ws.send(raw);
        } catch {
          // ignore closed socket
        }
      }
    }
  }

  private send(ws: WebSocket, msg: ServerToClientMessage): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // ignore closed socket
    }
  }
}

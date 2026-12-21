export interface Env {
  QUIZ_ROOM: DurableObjectNamespace;
  DB: D1Database;
}

export interface SocketAttachment {
  role: "host" | "player" | "pending";
  playerId?: string;
  name?: string;
}

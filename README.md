# PanQuiz Live

A fast, serverless, real-time MCQ live quiz app built on **Cloudflare Workers + Durable Objects + D1** with a **React + Vite + Tailwind CSS** frontend.

## Key Features
- **Host Live View (`/host/:code`)**: Scannable QR code + 6-digit room code, live player roster with kick option, authoritative server countdown timer, throttled response counter, optional live bars toggle, animated reveal chart, Top 10 leaderboard, podium, and CSV export.
- **Audience Mobile View (`/play/:code`)**: Zero-login join with **required display name**, instant answer lock-in (no spoilers while timer runs), simultaneous post-timer **CORRECT / WRONG** reveal with vibration, streak tracking, and reconnect support.
- **Quiz Builder (`/create` & `/edit/:id`)**: Create, edit, and delete MCQ quizzes saved in Cloudflare D1 (auto-seeds a sample 5-question quiz on first run).
- **Extensible Schema**: Every question has `type: "mcq"` and an optional `config` JSON field so future types (polls, true/false, image questions) plug in cleanly.

## Architecture
- `packages/shared` — Shared TypeScript types, WebSocket protocol, validation & speed-scoring helpers.
- `apps/api` — Cloudflare Worker + SQLite-backed `QuizRoom` Durable Object (WebSocket Hibernation + `alarm()` timer) + D1 database.
- `apps/web` — React + Vite + Tailwind CSS frontend (deployed free on Cloudflare Pages).

## Local Development

1. Install dependencies:
   ```bash
   npm install
   ```
2. Start both the API (`localhost:8787`) and Web UI (`localhost:5173`):
   ```bash
   npm run dev
   ```
3. Open `http://localhost:5173` on your laptop to host, and open `http://<YOUR-LOCAL-IP>:5173/play` (or scan the QR code) on your phone to test live!

> **Note:** D1 tables and the sample quiz are auto-created on first API request. You can also run `npm run db:migrate:local` anytime.

## Deploying to Cloudflare (Free Tier)

### 1. Deploy the API (`apps/api`)
```bash
cd apps/api
npx wrangler login
npx wrangler d1 create panquiz-db
```
Copy the `database_id` printed by Wrangler into `apps/api/wrangler.toml`, then run:
```bash
npx wrangler d1 migrations apply panquiz-db --remote
npx wrangler deploy
```

### 2. Deploy the Frontend (`apps/web`)
Set the environment variable `VITE_API_URL` to your deployed Worker URL (e.g., `https://panquiz-api.<your-subdomain>.workers.dev`), then build and deploy to Cloudflare Pages:
```bash
cd apps/web
npm run build
npx wrangler pages deploy dist --project-name panquiz-web
```

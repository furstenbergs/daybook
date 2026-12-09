# Daybook: working rules

SPEC.md is the brief; DECISIONS.md records agreed changes to it; README.md covers setup, deploys and restores. Read them before working.

- Keep it simple. Prefer fewer dependencies and less code. No premature abstractions.
- TypeScript strict mode everywhere. Shared types/schemas live in `src/shared`.
- Every API route goes through the auth middleware and the space-permission helper (`src/worker/repo/access.ts`).
- All user-facing strings go through i18n (en + de, `src/web/i18n/locales`). No hard-coded UI text.
- All day/date logic goes through `src/shared/date.ts`, which takes the user's time zone. Never use `new Date().toISOString().slice(0,10)` for "today".
- Write tests for: permission checks, rollover, date/input parsing, search.
- Small commits with clear messages. Don't commit secrets; use `.dev.vars` locally (git-ignored).
- Run `pnpm lint && pnpm typecheck && pnpm test` before saying a milestone is done.
- When unsure about a product decision, ask; don't invent features beyond SPEC.md.
- Work one milestone at a time; stop for review after each.
- Production deploys only through GitHub Actions, never `wrangler deploy` from a laptop.

## Commands

- `pnpm dev`: applies local D1 migrations, then runs Vite + the Worker in workerd (http://localhost:5173)
- `pnpm lint` / `pnpm format`: Biome (Markdown is excluded, so SPEC.md is never reformatted)
- `pnpm typecheck`: regenerates `worker-configuration.d.ts` and runs `tsc -b`
- `pnpm test`: Vitest; `unit` project on Node, `worker` project in workerd with a fresh local D1
- `pnpm test:e2e`: Playwright against installed Chrome, isolated D1 in `.wrangler/e2e`
- `pnpm db:generate`: drizzle-kit migration from `src/worker/db/schema.ts`. FTS5 stays hand-written SQL.

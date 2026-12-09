# Decisions

Agreed changes and clarifications to SPEC.md. Where this file and SPEC.md disagree, this file wins.

## M0 review (2026-12-09)

1. **FTS5 is a normal (not contentless) table.** `entries_fts(body, tags)` stores its own copy of the text so `snippet()`/`highlight()` work for M4. Its rowid comes from `entries_fts_map(rowid INTEGER PRIMARY KEY, entry_id TEXT UNIQUE)`, because the implicit `entries.rowid` can change on dump/restore. The repository layer keeps it in sync in the same D1 batch as the write.
2. **Nightly backup.** The hourly cron does a once-a-day dump (around 02:00 UTC) of every table except the FTS index (rebuildable) to gzipped JSON in R2 bucket `daybook-backups`. Retention is an R2 lifecycle rule (expire after 30 days), not code. If the dump exceeds the free-plan CPU limit, it moves to a scheduled GitHub Action. D1 Time Travel (7 days on free) is the second safety net.
3. **`ACCESS_AUD` and `ACCESS_TEAM_DOMAIN` are plain `vars` in `wrangler.jsonc`, not secrets.** They are not sensitive, and dashboard-only vars would be removed by `wrangler deploy`. The MVP needs no runtime secrets; `INTEGRATIONS_KEY` arrives with v2.
4. **Default spaces: Work (blue) and Personal (green).** Configurable through the `DEFAULT_SPACES` var (`"Name:colour,Name:colour"`). Seeded once, when a user is first created.
5. **Tasks saved into the past carry over immediately.** When a task is saved or reopened with `planned_day` before today and status open/doing, it is carried to today right away, with a `carried` event. This avoids waiting for the next daily rollover. Done tasks stay put, so back-filling "what I did yesterday" still works.
6. **Keyboard.** Alt+←/→ changes day only when the input is empty or not focused (it would otherwise steal macOS word-jumping). In the input, Tab nests the new line under the task shown in a visible "↳ under: …" chip (the selected task, else the last one added); Shift+Tab removes it. Tab on an empty input moves focus as usual.
7. **Search.** The last search term is automatically prefix-matched ("rd" finds "rds"). Diacritic folding (ü→u, so "Muller" finds "Müller") is enough for the MVP; "Mueller" → "Müller" is out of scope.
8. **Node runnability.** The code stays portable (Hono app in `src/worker/app.ts`, Worker specifics in `src/worker/index.ts` and the D1 driver setup), but there is no Node entrypoint in the MVP.
9. **PWA behind Access.** The manifest link uses `crossorigin="use-credentials"`. The Access application uses a long session (1 month), because installed iOS web apps have to sign in again when it expires.
10. **Deploy secrets live in the GitHub environment `prod`** (not `production`, as SPEC.md §12 says): `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, both as environment secrets. The API token's exact permissions are confirmed on the first deploy in M6.

## M1 implementation notes

- **Dev server:** `@cloudflare/vite-plugin` (one `vite dev` running the Worker in workerd with local D1), as Cloudflare now recommends. `wrangler dev` still works for the built output (`pnpm preview`).
- **Lint/format:** Biome instead of ESLint + Prettier (one dependency). Markdown is excluded.
- **Tests:** `@cloudflare/vitest-plugin` (the renamed `@cloudflare/vitest-pool-workers`).
- **Date display:** UI `en` formats dates as `en-GB` ("Monday 7 December", as in the mockups); `de` uses `de-CH`.
- **Space colours:** blue, orange, green, purple, teal, red, grey, each with a lighter dark-theme variant.
- **Language switch:** a Language control under Appearance in the sidebar, so both languages can be checked before the M5 settings page exists.

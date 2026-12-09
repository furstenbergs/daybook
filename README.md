# Daybook

A self-hosted daily planner and journal. Every day is a dated page holding that day's tasks, notes and log. Unfinished tasks carry over, and everything stays searchable. It runs on Cloudflare's free plan at **https://daybook.furstenbergs.com**, behind Cloudflare Access.

- **Brief:** [SPEC.md](SPEC.md)
- **Agreed changes and implementation notes:** [DECISIONS.md](DECISIONS.md)
- **Working rules for coding agents:** [CLAUDE.md](CLAUDE.md)

## Stack

| Part | Choice |
| --- | --- |
| API | Hono on a Cloudflare Worker (`src/worker`) |
| Data | Cloudflare D1 (SQLite) through Drizzle, migrations in `migrations/`, FTS5 search |
| Web | React + Vite, served as Workers static assets (`src/web`), TanStack Query, react-i18next (en/de) |
| Shared | Zod schemas, date and input parsing, search query building (`src/shared`) |
| Auth | Cloudflare Access; the Worker checks the Access JWT itself |
| Backups | Nightly SQL dump to R2 bucket `daybook-backups` (30-day lifecycle rule) |
| Weather | Open-Meteo (free, no key), called only by the Worker; set the place in Settings → Weather |
| CI/CD | GitHub Actions: lint, typecheck, tests, build, e2e; deploy on `main` |

## Local development

Requirements: Node 24 and pnpm 11. You don't need a Cloudflare login for local work: D1 and R2 are simulated locally.

```sh
pnpm install
cp .dev.vars.example .dev.vars   # then set DEV_USER_EMAIL to your address
pnpm dev                         # http://localhost:5173
```

- `pnpm dev` applies the local D1 migrations, then runs Vite with the Worker inside workerd (the Workers runtime). In development, `DEV_USER_EMAIL` stands in for Cloudflare Access. It only works when `ENVIRONMENT=development`, and production ignores it.
- **Phone on the same Wi-Fi:** run `pnpm dev --host`, then open `http://<your-mac-ip>:5173` (`ipconfig getifaddr en0` prints the IP). Anyone on that network is signed in as you while it runs.
- **Fresh local data:** stop the server, run `rm -rf .wrangler/state`, then `pnpm dev`.
- **Production-like run:** `pnpm preview` builds, then serves with `wrangler dev` (the service worker is active only in builds).

| Command | What it does |
| --- | --- |
| `pnpm lint` / `pnpm format` | Biome (Markdown files are left alone) |
| `pnpm typecheck` | Regenerates Worker types, then `tsc -b` |
| `pnpm test` | Vitest: `unit` project on Node, `worker` project in workerd with a fresh D1 per file |
| `pnpm test:e2e` | Playwright on your installed Chrome, on its own port and its own local D1 (`.wrangler/e2e`) |
| `pnpm check` | lint + typecheck + test + build |
| `pnpm db:generate` | New Drizzle migration from `src/worker/db/schema.ts` (the FTS5 parts are hand-written SQL) |

## Deploying

Production deploys happen **only** through GitHub Actions (`.github/workflows/ci-deploy.yml`), never with `wrangler deploy` from a laptop.

- Every push and pull request runs lint, typecheck, unit/API tests, the build and the e2e tests.
- A push to `main` that passes those checks runs the `deploy` job. It uses the GitHub environment `prod`, and two deploys never run at the same time. The job:
  1. applies new D1 migrations to the remote database;
  2. builds and runs `wrangler deploy` (Worker, static assets, hourly cron, custom domain);
  3. runs a smoke test: `/` must redirect to the Cloudflare Access login, and `/api/me` must not answer without Access. Otherwise the run fails.

To roll back, revert the commit on `main`. Migrations only ever add, so older code runs on a newer schema.

## One-time setup

You only need this for a new account or a rebuild. Production values are already in `wrangler.jsonc`.

**Cloudflare** (account *Furstenberg Consulting*, `3ead986332a606114c54527390d7f809`, which also holds the `furstenbergs.com` zone):

1. Run `pnpm wrangler login`.
2. Create the D1 database: `pnpm wrangler d1 create daybook --location weur`, then put the `database_id` in `wrangler.jsonc`.
3. Create the backup bucket and its retention rule:
   ```sh
   pnpm wrangler r2 bucket create daybook-backups
   pnpm wrangler r2 bucket lifecycle add daybook-backups expire-30d --expire-days 30
   ```
4. Set up Zero Trust and the Access application:
   - Choose a team name; the team domain is `furstenberg-consulting.cloudflareaccess.com`.
   - Create a self-hosted application for `daybook.furstenbergs.com` (the whole hostname).
   - Policy: allow your email only. Session duration: 1 month (installed iPhone apps have to sign in again when it expires).
   - Copy the application's AUD tag into `ACCESS_AUD`, and the team domain into `ACCESS_TEAM_DOMAIN`, in the `vars` of `wrangler.jsonc`. Neither is secret.
5. Don't create a DNS record for `daybook.furstenbergs.com`; the first deploy creates it (Workers custom domain).

**GitHub** (environment `prod`, as an environment secret; the account ID comes from `wrangler.jsonc`):

| Name | Value |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | API token for this account only, with **Account**: Workers Scripts Edit, D1 Edit, Workers R2 Storage Edit, Account Settings Read; and **Zone `furstenbergs.com`**: Workers Routes Edit, DNS Edit. If the first deploy fails on the custom domain or certificate, also add Zone › SSL and Certificates Edit. |

The app needs no runtime secrets (`INTEGRATIONS_KEY` arrives with v2 integrations).

## Operations

- **Hourly cron** (`0 * * * *`, UTC):
  - Carries over unfinished tasks for anyone whose local date changed. This also runs on the first request of a new day.
  - At 02:00 UTC: backs up to R2, then hard-deletes entries soft-deleted more than 30 days ago.
- **Weather:** the cron also keeps today's weather snapshot and finalises yesterday's, for everyone who has set a place.
- **Logs:** Cloudflare dashboard → Workers → `daybook` → Logs (observability is on). Each cron run logs one line of JSON (`{"cron": …}`).
- **Export:** Settings → Export: Markdown (zip, one file per day) or JSON. It's handy before risky changes.

## Restoring data

Pick the lightest option that covers the problem.

### A. Undo something recent: D1 Time Travel

D1 keeps a point-in-time history (7 days on the free plan). It restores the whole database in place.

```sh
pnpm wrangler d1 time-travel info daybook --timestamp 2026-12-09T08:00:00Z   # check the point in time
pnpm wrangler d1 time-travel restore daybook --timestamp 2026-12-09T08:00:00Z
```

### B. Restore a nightly backup (any of the last 30 days)

Backups are `daybook-YYYY-MM-DD.sql.gz` in the R2 bucket `daybook-backups`: gzipped SQL with one statement per line. The safe way is to restore into a **new** database, check it, and then switch the app over:

```sh
# 1. Fetch and unpack the backup
pnpm wrangler r2 object get daybook-backups/daybook-2026-12-09.sql.gz --remote --file backup.sql.gz
gunzip backup.sql.gz

# 2. Create an empty database (in a branch: put its name and id in wrangler.jsonc
#    under the DB binding)
pnpm wrangler d1 create daybook-restore --location weur

# 3. Create the tables, then load the backup (this also rebuilds the search index)
pnpm wrangler d1 migrations apply DB --remote
pnpm wrangler d1 execute DB --remote --file backup.sql

# 4. Check it
pnpm wrangler d1 execute DB --remote --command "SELECT count(*) FROM entries"
```

5. Merge the branch to `main`; the deploy then points the app at the restored database. Keep the old database until you're sure, then delete it with `pnpm wrangler d1 delete daybook`.

The dump format is tested: an automated test restores a dump into an empty database and compares every table. A restore with `wrangler d1 execute --file` has also been checked with awkward text (quotes, semicolons, `--`, line breaks, umlauts, emoji).

### C. Bring back a deleted entry

Deleted entries stay in the database for 30 days (soft delete). Find the entry, undelete it together with everything deleted with it, then rebuild the search index:

```sh
pnpm wrangler d1 execute DB --remote --command \
  "SELECT id, deleted_at, substr(body, 1, 60) FROM entries WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC LIMIT 20"

pnpm wrangler d1 execute DB --remote --command \
  "UPDATE entries SET deleted_at = NULL WHERE deleted_at = (SELECT deleted_at FROM entries WHERE id = '<id>')"

pnpm wrangler d1 execute DB --remote --file migrations/0002_fts_backfill.sql   # rebuilds search
```

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| Every request returns `{"error":{"code":"unauthorized"}}` in production | `ACCESS_AUD` or `ACCESS_TEAM_DOMAIN` in `wrangler.jsonc` doesn't match the Access application. |
| The deploy fails at "Apply D1 migrations" or "Deploy Worker" with an authentication error | The API token is missing a permission (see the table above), or the secret isn't in the `prod` environment. |
| `Invalid format for Authorization header` (codes 6003/6111) | The secret isn't an API token value: often the Global API Key, or the token's ID instead of its secret. The secret is shown only once, when you create or "Roll" a token. |
| `The given account is not valid or is not authorized` (code 7403) | The request went to an account the token can't use. The workflow takes the account from `wrangler.jsonc`; don't set `CLOUDFLARE_ACCOUNT_ID` in GitHub. Make sure the token is for the *Furstenberg Consulting* account. |
| The smoke test fails: "answered without Cloudflare Access" | The Access application doesn't cover `daybook.furstenbergs.com`. Fix it immediately: the Worker still rejects requests without a valid token, but Access should be the first line. |
| The iPhone app keeps asking to sign in | The Access session ran out; raise the session duration of the Access application. |

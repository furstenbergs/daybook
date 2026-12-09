# Daybook: build brief for Claude Code

This file is the single source of truth for building Daybook. Read it fully before writing any code. If something here is unclear or seems wrong, ask before guessing.

---

## 1. What Daybook is

Daybook is a self-hosted daily planner and journal. Every day is a dated page holding that day's tasks, notes and life log. Everything stays searchable for years. It replaces a paper notebook: it keeps what paper does well (a fresh dated page each morning, a list to tick off, zero setup) and fixes where paper fails (adding notes to older items, carrying unfinished items forward, finding things later).

The owner is a DevOps/cloud engineer who uses it for two employers' work and for personal/family life. Single user for now; the data model must support sharing later without a rewrite.

### Design principles (these override convenience)

1. **Today first.** The app opens on today's page with the cursor in the input box.
2. **One input box.** Tasks, notes and logs are added from the same place. The type is a chip, not a different screen.
3. **No manual needed.** A first-time user can add a task and tick it off without reading anything. Every task shows a checkbox. No syntax is required to create one. (The previous tool, Logseq, failed exactly here.)
4. **Few shortcuts.** Five keyboard shortcuts at most. Every action is also a visible button or swipe.
5. **Light to run.** A web page / PWA, not a large app to install.
6. **Nothing is copied.** A carried-over task is the same record on every day it appears, so its notes and history stay together.
7. **Plain text underneath.** Entry bodies are stored as short Markdown so an export is readable without the app.

---

## 2. Fixed technical decisions

Do not change these without asking.

| Area | Decision |
| --- | --- |
| Hosting | Cloudflare Workers (free plan) in account **Furstenberg Consulting**, account ID `3ead986332a606114c54527390d7f809` (set as `account_id` in `wrangler.jsonc`) |
| Domain | Custom domain **`daybook.furstenbergs.com`**, configured in `wrangler.jsonc` as `"routes": [{ "pattern": "daybook.furstenbergs.com", "custom_domain": true }]`. The `furstenbergs.com` zone must be in the same Cloudflare account. Disable the `workers.dev` URL in production (`"workers_dev": false`) so the app is reachable only through the custom domain behind Access |
| Deployment | **Only via GitHub Actions**, never `wrangler deploy` from a laptop for production. See section 12 |
| API | Hono, TypeScript, running on a Worker; keep it runnable on Node too (no Worker-only APIs leaking outside a thin adapter) |
| Database | Cloudflare D1 (SQLite) via Drizzle ORM, versioned migrations in `migrations/` |
| Search | SQLite FTS5 virtual table, tokenizer `unicode61 remove_diacritics 2` (must handle German and English) |
| Front end | React + TypeScript + Vite, served as static assets from the same Worker (Workers static assets) |
| Styling | Plain CSS with CSS custom properties (design tokens below). No Tailwind, no component library unless asked |
| State/data | TanStack Query for server state; optimistic updates for add/tick/edit |
| i18n | react-i18next, English (`en`) and German (`de`); all UI strings in locale files from day one |
| Auth (v1) | Cloudflare Access in front of the whole app. The Worker validates the `Cf-Access-Jwt-Assertion` header (JWKS from `https://<team>.cloudflareaccess.com/cdn-cgi/access/certs`, check `aud`) and maps the email to a `users` row (create on first sight). Local dev: a `DEV_USER_EMAIL` env var bypasses Access only when `ENVIRONMENT=development` |
| IDs | ULIDs (sortable, can be created client-side) |
| Tests | Vitest for unit/integration (API tested against a local D1 via Miniflare/`wrangler dev` tooling); Playwright smoke test for the main flow later |
| Package manager | pnpm |
| CI/CD | GitHub Actions: lint, typecheck, test on every push; deploy with `wrangler deploy` and apply D1 migrations on `main` |
| Time | All "day" logic uses the user's time zone (default `Europe/Zurich`), never UTC. Days are stored as `YYYY-MM-DD` strings |
| Cost | Must work entirely on Cloudflare's free plan. Free-plan Workers get 10 ms CPU per request, so keep handlers lean |

Cron Triggers run on UTC. Use an hourly cron and handle each user's local midnight in code.

---

## 3. Core concepts

- **Day**: one page per calendar date, created the first time it is opened.
- **Space**: a user-defined area of life (e.g. Mobixone, Yola Media, Personal). Users add, rename, recolour, archive and delete spaces. Every entry belongs to exactly one space. Access control is by space membership.
- **Entry**: the one table for everything written. `type` is `task`, `note` or `log`.
  - **Task**: has a status (`open`, `doing`, `done`, `dropped`), can be ticked, carried over, scheduled, followed up.
  - **Note**: free Markdown text, standalone on a day or attached to a parent entry (e.g. a note on a task).
  - **Log**: a timestamped record of something that happened ("19:00 Dinner with the neighbours").
- Entries nest via `parent_id`: sub-tasks (up to 3 levels) and notes on tasks.
- **Tag**: `#word` written inline in the body, detected on save.
- **Snapshot** (v2): data captured for a day from an integration (weather, Home Assistant) and kept forever.
- **Event** (v2): read-only item from an external calendar feed; never stored as an entry.

---

## 4. MVP scope

Build only these for the MVP. IDs match the spec doc.

**Day page**
- DP-1 App opens on today's page, titled with weekday and date (localised).
- DP-2 Previous/next day, and jump to any date from a mini month calendar.
- DP-3 Order on the page: (snapshot strip placeholder), carried-over tasks, today's tasks, notes and log.
- DP-4 Past days stay editable forever.

**Tasks**
- T-1 Add a task with one Enter/tap. Every task shows a checkbox.
- T-2 Status open / doing / done / dropped. Ticking = done.
- T-3 Sub-tasks, nested up to 3 levels.
- T-4 Add a note to any task on any later day; each note carries its date.
- T-5 Open tasks from earlier days appear under "Carried over" on today, showing origin date and days carried.
- T-6 Each task keeps a history (see `entry_events`).
- T-7 Plan a task for any future date ("tomorrow", "Mon", "15 Jan", ISO date). It is hidden until that day, then appears in that day's task list like any other task, and carries over if not done.
- T-8 Reorder tasks (drag on desktop, long-press on phone). Use fractional `position` strings.
- T-11 Upcoming view: everything planned for the next 30 days, grouped by date.
- T-12 Follow up: from any task or note, create a linked task on a later day. Both show a link to the other.

**Notes and log**
- N-1 Markdown in tasks and notes: bold, italic, lists, links, inline code, fenced code blocks with syntax highlighting and a copy button. Render safely (no raw HTML; sanitise).
- N-2 Log entries with a time, defaulting to now.

**Tags and spaces**
- TG-1 `#tags` detected inline, rendered as clickable links to a filtered search.
- TG-2 Space management: add, rename, recolour, archive, delete (delete only if empty, or with explicit "move entries to…" choice).
- TG-3 Filter day page and search by one or more spaces.

**Search**
- S-1 Full-text search over all entries and notes, results grouped by day, newest first, each opening its day with the entry highlighted.
- S-2 Filters: space, tag, type, status, date range.

**Language and appearance**
- L-1 UI in English and German, chosen per user (default from browser language). Dates/weekdays follow the language.
- L-2 Entries in either language are found by search (FTS5 diacritics folding).
- A-1 Light and dark themes. Default follows the device (`prefers-color-scheme`); settings offer System / Light / Dark, saved per user.

**Devices and access**
- D-1 Responsive web app, installable as a PWA (manifest, icons, service worker that caches the app shell only).
- U-1 Sign-in via Cloudflare Access; every record owned by a user and a space.
- U-2 Export everything: Markdown (one file per day, zipped) and JSON.

**Ops**
- Nightly D1 backup to an R2 bucket, keep 30 days (if R2 isn't set up yet, make it a no-op with a clear log line).

### Not in the MVP (design for them, don't build them)

Recurring tasks (incl. yearly), "someday" list, reminders with push notifications, photos, weather snapshots (Open-Meteo), Home Assistant outside-temperature snapshot, external calendars via ICS (incl. Microsoft 365 published calendars and a family birthdays calendar), quick capture via iOS Shortcut, offline editing, sharing spaces, passkeys. The schema below already has room for these.

---

## 5. Data model (starting point for the first migration)

Adjust types to Drizzle/SQLite idioms, but keep names and meaning.

```sql
CREATE TABLE users (
  id TEXT PRIMARY KEY,               -- ULID
  email TEXT NOT NULL UNIQUE,
  display_name TEXT,
  timezone TEXT NOT NULL DEFAULT 'Europe/Zurich',
  locale TEXT NOT NULL DEFAULT 'en', -- 'en' | 'de'
  theme TEXT NOT NULL DEFAULT 'system', -- 'system' | 'light' | 'dark'
  last_rollover_day TEXT,            -- YYYY-MM-DD of the last carry-over run for this user
  created_at TEXT NOT NULL
);

CREATE TABLE spaces (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  colour TEXT NOT NULL,              -- token name, e.g. 'blue', 'orange', 'green'
  owner_id TEXT NOT NULL REFERENCES users(id),
  position TEXT NOT NULL,
  created_at TEXT NOT NULL,
  archived_at TEXT
);

CREATE TABLE space_members (
  space_id TEXT NOT NULL REFERENCES spaces(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  role TEXT NOT NULL CHECK (role IN ('owner','editor','viewer')),
  added_at TEXT NOT NULL,
  PRIMARY KEY (space_id, user_id)
);

CREATE TABLE entries (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id),
  author_id TEXT NOT NULL REFERENCES users(id),
  parent_id TEXT REFERENCES entries(id),
  type TEXT NOT NULL CHECK (type IN ('task','note','log')),
  body TEXT NOT NULL,                -- Markdown
  status TEXT CHECK (status IN ('open','doing','done','dropped')), -- tasks only
  origin_day TEXT NOT NULL,          -- day it was written; never changes
  planned_day TEXT,                  -- tasks: day it is meant for (may be future)
  time TEXT,                         -- logs: HH:MM local
  position TEXT NOT NULL,            -- fractional index for ordering
  important INTEGER NOT NULL DEFAULT 0,
  follows_up_id TEXT REFERENCES entries(id),
  remind_at TEXT,                    -- v2
  recurrence TEXT,                   -- v2 (RRULE-like)
  completed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT                    -- soft delete; purge after 30 days
);
CREATE INDEX entries_space_planned ON entries(space_id, planned_day) WHERE deleted_at IS NULL;
CREATE INDEX entries_space_origin ON entries(space_id, origin_day) WHERE deleted_at IS NULL;
CREATE INDEX entries_parent ON entries(parent_id);

CREATE TABLE entry_events (
  id TEXT PRIMARY KEY,
  entry_id TEXT NOT NULL REFERENCES entries(id),
  actor_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL,                -- created | status | carried | rescheduled | edited | note_added | followed_up
  from_value TEXT,
  to_value TEXT,
  day TEXT NOT NULL,                 -- local day it happened
  at TEXT NOT NULL                   -- ISO timestamp
);
CREATE INDEX entry_events_entry ON entry_events(entry_id, at);

CREATE TABLE tags (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL REFERENCES spaces(id),
  name TEXT NOT NULL,                -- lowercase, without '#'
  UNIQUE (space_id, name)
);
CREATE TABLE entry_tags (
  entry_id TEXT NOT NULL REFERENCES entries(id),
  tag_id TEXT NOT NULL REFERENCES tags(id),
  PRIMARY KEY (entry_id, tag_id)
);

CREATE TABLE day_snapshots (         -- v2, create table now
  user_id TEXT NOT NULL REFERENCES users(id),
  day TEXT NOT NULL,
  source TEXT NOT NULL,              -- 'weather' | 'home_assistant'
  data TEXT NOT NULL,                -- JSON
  captured_at TEXT NOT NULL,
  PRIMARY KEY (user_id, day, source)
);

CREATE TABLE integrations (          -- v2, create table now
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL,                -- 'calendar_ics' | 'home_assistant' | 'weather'
  config TEXT NOT NULL,              -- encrypted JSON (AES-GCM, key from a Worker secret)
  enabled INTEGER NOT NULL DEFAULT 1
);

CREATE VIRTUAL TABLE entries_fts USING fts5(
  body, tags,
  content='', tokenize='unicode61 remove_diacritics 2'
);
-- Keep entries_fts in sync with triggers or in the repository layer (rowid mapping table if needed).
```

### Permission rule

Every query for entries, tags or spaces joins `space_members` on the signed-in user. Roles: owner (everything), editor (read + write entries), viewer (read only). Snapshots and integrations belong to a user and are never shared. Put this in one repository/helper layer so it can't be forgotten in a route. Write tests proving a user cannot read or write another user's space.

---

## 6. Key behaviours

### Carry-over

- A task has `origin_day` (never changes) and `planned_day`.
- Rollover for a user: for each open/doing task with `planned_day < today(user tz)`, set `planned_day = today` and write a `carried` event (`from_value` = old day, `to_value` = today).
- Runs from an hourly cron for users whose local date has changed since `last_rollover_day`, AND lazily on the first API call of a new local day (idempotent, guarded by `last_rollover_day`).
- Today's page shows them under "Carried over" with "from <origin_day> · N days".
- An earlier day's page still shows the task, marked "carried → <date>", derived from events.

### What a day page shows (`GET /api/days/:day`)

- Tasks with `planned_day = day`, split into: carried (origin_day < day and has a carried event into this day) and planned for this day.
- For past days: tasks whose `origin_day = day` or that were planned for that day, with their state on that day (carried away, done that day, etc.).
- Notes and logs with `origin_day = day`, logs ordered by `time`.
- Child entries (sub-tasks, notes on tasks) nested under parents.

### Scheduling and follow-ups

- `>tomorrow`, `>mon`…`>sun` (next occurrence), `>15 jan`, `>2027-01-15`. Also German: `>morgen`, `>mo`, `>di`, `>mi`, `>do`, `>fr`, `>sa`, `>so`.
- A future-planned task is not shown before its day, except in Upcoming.
- Follow-up = new task with `follows_up_id` → original; write `followed_up` event on the original.

### Input line parsing (shown as chips before saving, never required)

| Write | Meaning |
| --- | --- |
| `#word` | tag |
| `>date` | plan for that day |
| `HH:MM` at the start of a log | log time |
| `!` at the end | important (sorted first) |

### Keyboard (desktop; exactly these five)

Enter = save line · Tab / Shift+Tab = nest under item above / outdent · Cmd/Ctrl+K = search · Alt+←/→ = previous/next day · Esc = close panel/cancel.

### Phone gestures

Tap checkbox = done · swipe right = done · swipe left = reveal "Tomorrow" / "Pick day" · tap item = bottom sheet with sub-tasks, notes, history and an "Add note" box.

---

## 7. API (REST, JSON, all under `/api`)

Suggested; refine as needed, keep it small.

- `GET /api/me`, `PATCH /api/me` (locale, theme, timezone)
- `GET/POST /api/spaces`, `PATCH/DELETE /api/spaces/:id`
- `GET /api/days/:day?spaces=…`
- `GET /api/upcoming?days=30`
- `POST /api/entries`, `PATCH /api/entries/:id`, `DELETE /api/entries/:id` (soft)
- `POST /api/entries/:id/move` (reorder/reparent), `POST /api/entries/:id/follow-up`
- `GET /api/entries/:id` (with children, notes, events, follow-up links)
- `GET /api/search?q=…&spaces=…&tags=…&type=…&status=…&from=…&to=…`
- `GET /api/export?format=md|json`
- `POST /api/ingest/…` reserved for v2 integrations (Access service token)

Validate all input with Zod. Return consistent error JSON.

---

## 8. Visual design (match the mockups)

Mockups: desktop "Today" (sidebar + day + task detail panel), phone "Today", phone task sheet, desktop search, phone "Today" dark. Key layout:

- **Desktop**: left sidebar (~232–260 px: app name, mini month calendar with today highlighted, spaces list with colour dot and count, tags, search button with ⌘K hint, Appearance System/Light/Dark switch); centre column max ~760 px (prev/next/Today buttons, big date heading, "Year · Week N", snapshot chips row, input bar, sections "Carried over · N", "Today · N tasks · N done", "Notes and log"); right detail panel ~300–360 px for the selected task (status, planned day, tags, sub-tasks, dated notes, add-note box, history). Panels stack on narrow screens.
- **Phone**: header with ‹ date › , chips row, space filter chips, sections as above, input bar fixed at the bottom above the keyboard with Task/Note/Log chips and space chip.
- Rows: white card, 1 px border, 10 px radius, checkbox left, body, meta line below, space dot/name right. Carried-over meta uses an amber badge "from Thu 3 Dec · 4 days". Done tasks: struck through, muted.
- Section headings: 12–13 px, uppercase, letter-spaced, muted.
- Fonts: Inter (body), Space Grotesk (headings, app name). Self-host them via `@fontsource` packages (no Google Fonts requests at runtime).
- Touch targets ≥ 44 px. Text contrast ≥ 4.5:1 in both themes. Icons: inline SVG stroke icons (e.g. lucide-react), never emoji.

### Design tokens

| Token | Light | Dark |
| --- | --- | --- |
| `--bg` | #F6F5F1 | #161614 |
| `--surface` | #FFFFFF | #22221F |
| `--surface-muted` | #EAE8E1 | #2C2B28 |
| `--border` | #E3E1DA | #3A3934 |
| `--text` | #1D1D1B | #EDECE7 |
| `--text-muted` | #5F5E58 | #A8A69E |
| `--accent` (links, focus, selection) | #2457A6 | #7AA7F0 |
| `--accent-fill` (buttons with white text) | #2457A6 | #3B6FC4 |
| `--carried-bg` / `--carried-text` | #FBEBD9 / #7A3A08 | #4A2E14 / #F6C99A |
| `--highlight` (search match) | #FDE7A8 | #5A4A12 |
| Space colours | blue #2457A6, orange #B4570F, green #2F7A4B, plus 3–5 more of similar lightness | lighter variants that pass contrast on `--surface` |

Theme: `data-theme="light|dark"` on `<html>`; "system" follows `prefers-color-scheme` and reacts to changes live. Set the theme before first paint to avoid a flash.

---

## 9. Repository layout (suggested)

```
daybook/
  SPEC.md                 (this file)
  CLAUDE.md               (short working rules, see section 11)
  wrangler.jsonc
  package.json
  migrations/             (D1 SQL migrations generated by drizzle-kit)
  src/
    worker/               (Hono app, routes, auth, cron, repositories, date utils)
    shared/               (Zod schemas, types, input-line parser, date parsing — used by both sides)
    web/                  (React app: pages, components, i18n, styles/tokens.css)
  public/                 (PWA manifest, icons)
  tests/
  .github/workflows/
```

---

## 10. Milestones

Work one milestone at a time. At the end of each: run lint, typecheck and tests, summarise what was built, list anything I must do by hand, commit, and STOP for my review before starting the next.

**M0 – Plan.** Read this file. Reply with: your implementation plan per milestone, any questions or disagreements, and the exact manual steps I need to do in Cloudflare (account, `wrangler login`, D1 database, R2 bucket, Access application + team domain + AUD tag, secrets). Do not write code yet.

**M1 – Skeleton.** pnpm project, Vite + React, Hono Worker serving API and static assets, Drizzle + first migration (full schema above), local dev with `wrangler dev` and a local D1, auth middleware (Access JWT + dev bypass), `GET /api/me` creating the user and three default spaces (Work, Personal, plus one I can rename), design tokens + light/dark theme + i18n plumbing, GitHub Actions CI (lint, typecheck, test). Acceptance: `pnpm dev` shows an empty "Today" page in both languages and both themes.

**M2 – Day page and tasks.** Entries CRUD, input line with type chip and space chip, parsing (`#tag`, `>date`, `HH:MM`, `!`), tick/status, sub-tasks, notes on tasks, task detail panel/sheet, history events, day navigation and mini calendar, reorder. Acceptance: I can plan a day, tick things off, add notes to tasks, nest sub-tasks, on desktop and phone widths.

**M3 – Carry-over, scheduling, follow-ups.** Rollover (cron + lazy), "Carried over" section, past-day "carried →" markers, future planning, Upcoming view, follow-ups. Unit tests for rollover across time zones and DST, and for date parsing in EN/DE. Acceptance: tasks behave correctly across simulated midnights.

**M4 – Search and tags.** FTS5 index kept in sync, search page with filters, tag links, highlight of matches, umlaut/diacritic folding test. Acceptance: searching "rds", "Muller" (finds "Müller"), and "#aws" works.

**M5 – Spaces, settings, export, PWA.** Space management UI, settings (language, theme, time zone), Markdown/JSON export, PWA manifest + service worker, nightly R2 backup cron. Acceptance: installable on iPhone home screen; export opens as readable Markdown.

**M6 – Deploy.** Production deploy to `daybook.furstenbergs.com` through the GitHub Actions workflow in section 12, migrations applied automatically, Access protecting the hostname, short README with setup and restore-from-backup steps. (The CI part of the workflow exists from M1; M6 switches on the deploy job.)

After M6, v2 work (calendar ICS incl. Microsoft 365, weather, Home Assistant, reminders, recurring tasks) will be specified separately.

---

## 11. Working rules for Claude Code (also put these in CLAUDE.md)

- Keep it simple. Prefer fewer dependencies and less code. No premature abstractions.
- TypeScript strict mode everywhere. Shared types/schemas live in `src/shared`.
- Every API route goes through the auth middleware and the space-permission helper.
- All user-facing strings go through i18n (en + de). No hard-coded UI text.
- All day/date logic goes through one date utility module that takes the user's time zone. Never use `new Date().toISOString().slice(0,10)` for "today".
- Write tests for: permission checks, rollover, date/input parsing, search.
- Small commits with clear messages. Don't commit secrets; use `.dev.vars` locally (git-ignored) and `wrangler secret` in production.
- Run lint, typecheck and tests before saying a milestone is done.
- When unsure about a product decision, ask; don't invent features beyond this file.

---

## 12. Deployment (GitHub Actions → Cloudflare)

Target: Cloudflare account **Furstenberg Consulting** (`3ead986332a606114c54527390d7f809`), Worker served on **`https://daybook.furstenbergs.com`**.

### Workflow `.github/workflows/ci-deploy.yml`

- **On every push and pull request:** install (pnpm, cached), lint, typecheck, unit tests, build.
- **On push to `main` only, after the checks pass** (job `deploy`, `needs: ci`, GitHub environment `production`):
  1. `wrangler d1 migrations apply <db-name> --remote`
  2. `wrangler deploy`
     Use the official `cloudflare/wrangler-action` (pin a major version) or `pnpm wrangler` with the env vars below.
- `concurrency: production-deploy` so two deploys never run at once.
- No manual production deploys from a laptop. Local work uses `wrangler dev` with a local D1.

### GitHub configuration (I will set these up; list them for me in M0)

| Name | Kind | Value |
| --- | --- | --- |
| `CLOUDFLARE_ACCOUNT_ID` | Actions variable (or secret) | `3ead986332a606114c54527390d7f809` |
| `CLOUDFLARE_API_TOKEN` | Actions secret, in the `production` environment | API token scoped to this account only, with the minimum permissions: Workers Scripts Edit, D1 Edit, Workers R2 Storage Edit, and Zone › Workers Routes Edit + DNS Edit on `furstenbergs.com` (needed for the custom domain). Tell me in M0 if any other permission is needed |

Worker runtime secrets (e.g. `ACCESS_AUD`, `ACCESS_TEAM_DOMAIN`, `INTEGRATIONS_KEY`) are set once with `wrangler secret put` or the dashboard, not stored in GitHub, unless you propose a reason to manage them from the workflow.

### Cloudflare Access

Create a self-hosted Access application for `daybook.furstenbergs.com` (whole hostname), policy: allow my email only. The Worker still validates the Access JWT itself (section 2), so a mis-configured route can't expose data. Later, v2 ingest endpoints (Home Assistant, iOS Shortcut) use an Access service token.

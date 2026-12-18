# Decisions

Agreed changes and clarifications to SPEC.md. Where this file and SPEC.md disagree, this file wins.

## M0 review (2026-12-09)

1. **FTS5 is a normal (not contentless) table.** `entries_fts(body, tags)` stores its own copy of the text so `snippet()`/`highlight()` work for M4. Its rowid comes from `entries_fts_map(rowid INTEGER PRIMARY KEY, entry_id TEXT UNIQUE)`, because the implicit `entries.rowid` can change on dump/restore. The repository layer keeps it in sync in the same D1 batch as the write.
2. **Nightly backup.** The hourly cron does a once-a-day dump (around 02:00 UTC) of every table except the FTS index (rebuildable) to gzipped JSON in R2 bucket `daybook-backups`. Retention is an R2 lifecycle rule (expire after 30 days), not code. If the dump exceeds the free-plan CPU limit, it moves to a scheduled GitHub Action. D1 Time Travel (7 days on free) is the second safety net.
3. **`ACCESS_AUD` and `ACCESS_TEAM_DOMAIN` are plain `vars` in `wrangler.jsonc`, not secrets.** They are not sensitive, and dashboard-only vars would be removed by `wrangler deploy`. The MVP needs no runtime secrets; `INTEGRATIONS_KEY` arrives with v2.
4. **Default spaces: Work (blue) and Personal (green).** Configurable through the `DEFAULT_SPACES` var (`"Name:colour,Name:colour"`). Seeded once, when a user is first created.
5. **Tasks saved into the past carry over immediately.** When a task is saved or reopened with `planned_day` before today and status open/doing, it is carried to today right away, with a `carried` event. This avoids waiting for the next daily rollover. Back-filling works through the "done on a past page" rule in the M3 notes: tick the task on that day's page.
6. **Keyboard.** Alt+←/→ changes day only when the focused text field is empty or nothing is focused (it would otherwise steal macOS word-jumping). *Replaced after the MVP:* Tab-nesting from the old input box is gone, together with the box (see "After the MVP"); sub-tasks are added in the task's detail panel.
7. **Search.** The last search term is automatically prefix-matched ("rd" finds "rds"). Diacritic folding (ü→u, so "Muller" finds "Müller") is enough for the MVP; "Mueller" → "Müller" is out of scope.
8. **Node runnability.** The code stays portable (Hono app in `src/worker/app.ts`, Worker specifics in `src/worker/index.ts` and the D1 driver setup), but there is no Node entrypoint in the MVP.
9. **PWA behind Access.** The manifest link uses `crossorigin="use-credentials"`. The Access application uses a long session (1 month), because installed iOS web apps have to sign in again when it expires.
10. **The deploy secret lives in the GitHub environment `prod`** (not `production`, as SPEC.md §12 says): `CLOUDFLARE_API_TOKEN`. The account ID comes only from `account_id` in `wrangler.jsonc`, not from a `CLOUDFLARE_ACCOUNT_ID` secret. The first M6 deploy failed with 7403, most likely because that secret overrode it with another value.

## M1 implementation notes

- **Dev server:** `@cloudflare/vite-plugin` (one `vite dev` running the Worker in workerd with local D1), as Cloudflare now recommends. `wrangler dev` still works for the built output (`pnpm preview`).
- **Lint/format:** Biome instead of ESLint + Prettier (one dependency). Markdown is excluded.
- **Tests:** `@cloudflare/vitest-plugin` (the renamed `@cloudflare/vitest-pool-workers`).
- **Date display:** UI `en` formats dates as `en-GB` ("Monday 7 December", as in the mockups); `de` uses `de-CH`.
- **Space colours:** blue, orange, green, purple, teal, red, grey, each with a lighter dark-theme variant.
- **Language switch:** a Language control under Appearance in the sidebar, so both languages can be checked before the M5 settings page exists.

## M2 implementation notes

- **Where entries belong:**
  - A task's `origin_day` is the page it was written on, or today if the page is in the future. `planned_day` is the `>date` if given, else the page day.
  - Top-level notes and logs belong to the page they were written on.
  - Notes on tasks always carry the real date they were written (T-4).
  - Sub-tasks have no `planned_day`; they live under their parent and follow it.
- **Nesting:**
  - Only tasks have children: sub-tasks and notes. Logs are always top level.
  - Tasks nest at most 3 levels deep, checked on the server.
  - Children always take their parent's space. Moving a task to another space moves its whole subtree and re-links the tags.
- **Ordering:**
  - Important tasks come first, then manual order (fractional `position`).
  - Notes and logs are ordered by time; a note's time is its creation time in the user's time zone.
- **Reorder and reparent:** `POST /api/entries/:id/move` takes `{ parentId, afterId?, beforeId? }` and the server picks the position.
- **Client-side ULIDs:** entries are created with a client-generated id, so the optimistic row keeps its id. A duplicate id returns 409.
- **Day data:** `GET /api/days/:day` always returns all spaces; the space filter is applied in the browser, so switching filters needs no refetch.
- **Routing:** URL state is `/day/YYYY-MM-DD` (or `/` for today), `?e=<entry>` for the open panel and `?s=<space,…>` for the filter. It's a small router of our own, not a library.
- **Gestures:**
  - Drag to reorder: mouse drag on desktop, long-press then drag on touch.
  - Swipe right marks a task done; swipe left reveals Tomorrow / Pick day.
  - All built on pointer events, without a library.
- **Accessibility:**
  - Checkboxes are native, with indeterminate meaning "doing".
  - Rows open on click or tap. Keyboard users get a "details" button that appears on focus, because rows contain links and can't be `<button>`s.
- **Markdown:** `markdown-it` with raw HTML off and target/rel set on links. Since M4, `#tags` are links to a tag search, and code blocks have highlighting and a copy button (see the M4 notes).
- **Saving:**
  - Entry writes are optimistic and share one mutation key.
  - Each write cancels any running day refresh. Only the last write to finish refreshes, so a refresh can't land while other writes are still being saved. CI showed that one could otherwise wipe their optimistic rows.
  - On failure, a short message appears and the final refresh restores the server state.
  - `tests/e2e/race.desktop.spec.ts` simulates that timing.
- **E2E:** Playwright (`pnpm test:e2e`) runs against the installed Chrome (no browser download) with a separate local D1 (`.wrangler/e2e`) and user `e2e@example.com`. It also runs in CI.
- **Biome:** `useMathMinMax` is off because its auto-fix turned an ISO date string comparison into `Math.min`. `noDescendingSpecificity` is off as CSS noise.

## M3 implementation notes

- **Rollover** (`src/worker/repo/rollover.ts`): one function, run lazily by the user middleware on the first request of a new local day and by the hourly cron (`0 * * * *`, UTC) for every user whose local date changed.
  - It carries open/doing top-level tasks planned before today in spaces where the user is owner or editor; sub-tasks follow their parent.
  - It writes one `carried` event per task per run. Several missed days become a single step (3 Dec → 8 Dec).
  - Safe if two runs overlap: the event insert and the update only touch tasks still on their old day, and a D1 batch is one transaction. The batch uses raw D1 statements (`db.$client`), because Drizzle's raw SQL can't join a batch.
  - Tested with a simulated clock: Zurich vs New York and Los Angeles, the March and October DST changes (including the 25-hour day), races, and viewer-only spaces.
- **Day view:** `carried` (open tasks carried into this day) is separate from `tasks` (planned for this day). Past days also get `departed`: tasks written or planned there that have moved on. Each is marked "carried → day", "moved → day" (rescheduled) or "planned for day" (written there for a later day). Those markers only appear on past days, never on today.
- **Done on a past page:** ticking a task done or dropping it while viewing an earlier day moves it back to that day ("done that day"), with a `rescheduled` event. The page sends this as `onDay` on `PATCH /api/entries/:id`. It's ignored for days before the task existed and for ticks on today's page.
- **Upcoming:** `GET /api/upcoming?days=30` returns top-level tasks after today, any status. It's a page at `/upcoming`, linked from the sidebar and from under today's tasks on phone and desktop.
- **Follow-ups:** `POST /api/entries/:id/follow-up { plannedDay, body? }` works from a task or note (not a log). It creates a task in the same space with `follows_up_id` and writes `followed_up` on the original. The detail panel shows both directions, limited to entries the user can see.
- **History:** consecutive carry-overs collapse into one line, e.g. "Carried over 4× · 4, 5, 6, 7 Dec".
- **E2E:** the Playwright dev server runs with `--bypass-lock`, so tests work while your own `pnpm dev` is running. Separate port and database.

## M4 implementation notes

- **Search index:** the repository layer keeps `entries_fts` in sync, in the same D1 batch as the write.
  - Create inserts the map row and the FTS row; a body edit updates it; a delete removes the whole subtree.
  - The virtual table is declared for Drizzle in `src/worker/db/fts.ts`, outside `schema.ts`, so drizzle-kit never tries to create it.
  - Migration `0002_fts_backfill.sql` indexes entries written before M4.
- **Query building** (`src/shared/search.ts`):
  - Every word is quoted, so FTS5 operators (`AND`, `OR`, `NOT`, `NEAR`, `-`, `*`, `:`) are plain text and user input can't break the query.
  - The last word is prefix-matched, so "snap rds" needs the whole word "snap".
  - `#word` in the search box becomes a tag filter.
  - Folding (Müller ↔ Muller, Übergabe ↔ ubergabe) comes from the tokenizer. "ß" vs "ss" and "ue" vs "ü" are not folded.
- **Search API:** `GET /api/search?q&spaces&tags&type&status&from&to` returns up to 100 results plus `hasMore`.
  - Each result has its day page: a top-level task's planned day, otherwise the day it was written.
  - Results are newest day first; within a day, best match first.
  - Snippets mark matches with control characters (\u0002/\u0003); the page turns those into `<mark>` with React, so nothing is injected as HTML.
  - Notes on tasks include their parent's text for context.
  - Tag filters require all the given tags.
- **Tags:** `GET /api/tags` returns the tags in use with counts, most used first. The sidebar shows the top 15.
  - Tag links are real `<a href="/search?tags=x">` elements, handled by one capture-phase click listener, so a tag inside a row opens a tag search instead of the detail panel.
- **Search page:** at `/search`, with the query and filters in the URL. Typing updates the URL after 200 ms and replaces the history entry, so Back leaves search.
  - Opening a result goes to its day with the entry selected, the panel open, and the row scrolled into view.
  - ⌘K/Ctrl+K opens search from anywhere and focuses the box if already there. That's the fifth and last keyboard shortcut.
  - Phone: a search chip at the start of the space-filter row.
- **Code blocks:** highlight.js core with 15 languages (bash, yaml, json, ts/js, python, sql, go, dockerfile, diff, ini, powershell, xml, css, plaintext). `hcl`/`tf`/`toml` use the `ini` highlighter.
  - Colours are theme tokens (`--code-*`) checked for contrast in both themes.
  - The copy button uses the Clipboard API and briefly shows "Copied".
- **Bundle:** the main JS is about 207 kB gzipped after highlight.js. Slimming (lazy-loading the highlighter and Markdown) is planned for M5's PWA work.

## M5 implementation notes

- **Spaces:** `POST /api/spaces`, `PATCH /api/spaces/:id` (name, colour, archived), `DELETE /api/spaces/:id[?moveTo=<id>]`. Only the owner can manage a space. `GET /api/spaces` now includes `entryCount` (live entries).
  - A space with live entries needs `moveTo`. All its entries move there, deleted ones included; tags with the same name merge, the rest change space; search keeps working. Otherwise the API answers 409 `space_not_empty` with the count.
  - An empty space is deleted directly, and its soft-deleted entries are purged.
  - The last active space you can write to can't be archived or deleted (400 `last_space`). Archived spaces disappear from the input bar and sidebar; their entries stay visible on day pages and in search.
- **Settings page** (`/settings`; gear in the sidebar and on phone):
  - Language, theme and time zone. Language moved here from the sidebar, as in the mockup; Appearance stays in the sidebar too.
  - Space management: rename inline, colour swatches, archive/restore, delete with "move entries to…", add.
  - Export links and a note on backups and deletion.
- **Export:** `GET /api/export?format=json|md`, downloaded as an attachment.
  - JSON: spaces, entries (with tags and parents) and events.
  - Markdown: a zip of `daybook/YYYY/YYYY-MM-DD.md`, headings in the user's language. Tasks appear on their planned day with `[ ]`/`[x]`, with sub-tasks and dated notes nested; notes and logs on the day they were written, with their time.
  - Deleted entries are left out. The zip is stored uncompressed to keep Worker CPU low.
- **Nightly jobs** (hourly cron, 02:00 UTC run):
  1. **Backup:** a gzipped SQL dump to R2 `daybook-YYYY-MM-DD.sql.gz`.
     - One INSERT per line, tables in foreign-key order, with `PRAGMA defer_foreign_keys`. Newlines in text are written as `char(10)`, so the dump replays line by line.
     - The search index is rebuilt at the end.
     - A test replays a dump into an emptied database and checks the counts, the text and search.
     - Without the R2 binding the backup logs a line and skips.
  2. **Purge:** entries soft-deleted more than 30 days ago are hard-deleted with their events, tags and search rows. Follow-up links pointing at them are cleared, and unused tags are removed.
  - Retention of backups is the R2 lifecycle rule (decision #2).
- **PWA:**
  - `manifest.webmanifest`, loaded with `crossorigin="use-credentials"`. Icons are generated from `public/icons/icon.svg`: 192/512, maskable 512 and the 180 Apple touch icon.
  - The `sw.js` service worker is registered in production only. Pages are network-first with the cached shell as offline fallback, and an Access login redirect is never cached; `/assets` and `/icons` are cache-first; `/api` is never touched.
  - `_headers` serves `sw.js` and the manifest with `no-cache`.
  - I tested it on a production build in `wrangler dev`: shell and assets cached, `/api` not, and the shell loads offline.
- **Bundle:** highlight.js is loaded only when the first code block renders, and shared constants moved to a Zod-free `src/shared/constants.ts`. The main JS went from 207 kB to 163 kB gzipped, with the highlighter as a separate 24 kB chunk.
- **Phone layout fix:** the grid column is `minmax(0, 1fr)`, so a wide chips row scrolls instead of making the page wider than the screen. The e2e test now checks that.

## M6 implementation notes

- **Deploy job switched on:** after `ci` passes on a push to `main`, in GitHub environment `prod`, with `concurrency: production-deploy`. Steps:
  1. `wrangler d1 migrations apply DB --remote --config wrangler.jsonc`, run before the build, because the Vite build writes its own redirected wrangler config;
  2. `pnpm build`;
  3. `wrangler deploy`;
  4. a smoke test that fails the run unless `/` redirects to `furstenberg-consulting.cloudflareaccess.com` and `/api/me` doesn't answer 200. It waits up to 2 minutes for the custom domain's DNS and certificate on the first deploy.
- **The database is referred to by its binding `DB`** in CI, scripts and README commands, not by the name `daybook`, so a restore into a new database only changes `wrangler.jsonc`.
- **Checked before switching on:**
  - `wrangler deploy --dry-run`: 118 kB gzipped upload, all bindings, cron, custom domain, `workers_dev`/`preview_urls` off.
  - No existing DNS record for the hostname; the zone is on Cloudflare.
  - A real restore with `wrangler d1 execute --file` of a dump with hostile text (quotes, `;`, `--`, CRLF, umlauts, emoji, SQL-looking bodies) came back byte-for-byte with search working.
  - The README's undelete procedure, on a local copy.
- **README** covers local development, commands, how deploys work, one-time Cloudflare/GitHub setup, operations, three restore paths (D1 Time Travel, nightly R2 backup into a new database, undeleting an entry) and troubleshooting.

## After the MVP

### 2026-12-09: "+ New …" buttons instead of the input box

Requested after using the app. The single-line box at the top (on phones, a bar fixed at the bottom) felt bulky and busy, and it was poor for multi-line notes. This **replaces SPEC.md §1 principles 1 and 2** ("cursor in the input box on open", "one input box"):

- **Where:** "+ New task" sits under the day's tasks; "+ New note" and "+ New log" under Notes and log. It's the same on phone and desktop, and nothing is open when the page loads.
- **Editor:** each button opens an editor in place (`src/web/components/Composer.tsx`) with:
  - a growing text area (Markdown);
  - space chips (default: the single filtered space, else the last used, else the first);
  - for tasks, day chips (this page's day / tomorrow / pick a date);
  - for logs, a time field set to now.
- **Keys:**
  - Tasks: Enter saves and keeps the editor open, empty, for the next task; Shift+Enter is a new line. After each save the day goes back to the page's day; the space choice stays.
  - Notes and logs: Enter is a new line; ⌘/Ctrl+Enter or Save saves and closes.
  - Esc cancels.
- **Optional syntax still works** (`#tag`, `>date`, trailing `!`, leading `HH:MM` in logs) and shows as removable chips.
- **Sub-tasks:** Tab-nesting is gone; sub-tasks are added in the task's detail panel. The keyboard shortcuts are now Enter, ⌘/Ctrl+K, Alt+←/→ and Esc.
- **Empty states** are a short line ("No tasks yet.") with the button right below, instead of a dashed box.

### 2026-12-09: Weather (first v2 slice)

Decided with you: weather for **today** with an **hourly detail**; the place is set through a **search in Settings** and stored **plain** (town-level). There's no forecast for future days and no backfill of older days.

- **Source:** Open-Meteo (free, no key, CC BY 4.0; the attribution link is shown with the hours). Only the Worker calls it; the browser never does. The base URLs are `vars` (`OPEN_METEO_URL`, `OPEN_METEO_GEOCODING_URL`), so tests can point them at a fake.
- **Place:** `PATCH /api/me { weatherPlace }`; `GET /api/me` returns it.
  - Stored as one `integrations` row (kind `weather`, JSON `{ v: 1, place }`), coordinates rounded to 2 decimals (about 1 km). It's not encrypted: nothing in it is secret. Encryption (`INTEGRATIONS_KEY`) comes with integrations that hold credentials or private URLs.
  - `GET /api/places?q=` proxies the place search, in the user's language. If it fails: 502 `upstream`.
- **Weather:** `GET /api/weather/:day` returns a `WeatherDto` or `null` (no place, a future day, or a past day with nothing recorded).
  - Today's value is stored in `day_snapshots` (source `weather`) and refreshed at most hourly.
  - A past day that was recorded while still ahead is fetched once more and marked `final`, if it's within 90 days. After that it stays with the day.
  - If Open-Meteo fails, the stored value is shown.
  - Changing the place drops today's snapshot.
- **Cron:** every hourly run keeps today's snapshot (refreshing after 3 hours) and finalises yesterday's, for everyone with a place, so days get weather even when the app isn't opened.
- **UI:** a chip in the day's snapshot strip ("3° – 7°, rain", with a lucide icon). It opens the hours (time, icon, temperature, rain chance from 10%) centred on the current hour, plus the place, the day's rain total and the attribution. Weather codes map to 14 kinds with en/de descriptions.
- **Tests:**
  - API tests stub `fetch`.
  - Browser tests run against `tests/e2e/fake-open-meteo.mjs` (a second Playwright web server), so CI never calls the real service.
  - The real response shapes were checked once by hand against the parser.

### 2026-12-09: Small layout changes

- **Appearance is only in Settings now.** The sidebar no longer has it, which leaves it calmer than the desktop mockup.
- **The weather chip sits on the "Year · Week" line** under the date (centred on phones), instead of on its own row. The hourly panel opens full width below. The separate snapshot strip is gone; future snapshot chips (Home Assistant, calendar) will join the same line.

### 2026-12-10: Done tasks sink to the bottom

Requested after using the app: a mix of ticked and open tasks was hard to scan. **Task order is now open/doing first, then done/dropped; within each group important first, then manual order.** This replaces the first "Ordering" bullet in the M2 notes.

- It's only a sort rule (`src/shared/order.ts`, used by the server and by `TaskList`). Ticking doesn't change `position`, so unticking puts a task back where it was.
- It applies everywhere tasks are listed: today, carried over, past days, Upcoming and sub-tasks.
- The browser re-sorts as well, so a ticked row moves straight away instead of waiting for the server.
- Dragging an open task in among done ones leaves it last among the open ones.

### 2026-12-10: Dragging rows is visible again

The dragged row was clipped by its own wrapper (`overflow: hidden`, there for the swipe actions), so it seemed to slide behind the other rows, and the drop line was clipped the same way.

- Wrappers now clip only while swiping. The drag moves the whole wrapper, which sits above the other rows.
- The drop line is drawn above the dragged row.
- A grip (⋮⋮) shows on hover, on devices with a mouse only. Phones still use long-press.
- The desktop drag test checks the dragged row and drop line mid-drag.

### 2026-12-10: Ticking doesn't scroll the page

When a ticked task sank, the browser's scroll anchoring moved the page by one row to follow the rows that shifted. Task lists now have `overflow-anchor: none`, so the page stays where it is and only the row moves. `tests/e2e/tick-scroll.desktop.spec.ts` covers it.

### 2026-12-11: Someday list

Requested after using the app: tasks with no real due date and low priority were carried over every day and filled the daily list. This builds the "someday" list from SPEC.md §4 ("Not in the MVP"). Decided with you: it's called **Someday / Irgendwann**, it **shows how long each task has been there**, and there's **no bulk move** for now.

- **Data:** a Someday task is a top-level task with `planned_day = NULL`. No migration was needed. Rollover only touches tasks planned before today, so these are never carried.
- **API:**
  - `GET /api/someday` returns those tasks with their sub-tasks, in manual order.
  - `POST /api/entries { someday: true }` creates one.
  - `PATCH /api/entries/:id { plannedDay: null }` moves a task there, and a day moves it back. Both write a `rescheduled` event, with `to_value` / `from_value` NULL standing for Someday.
- **How long it's been there:** each Someday task has `somedaySince`, the local day of its last move there (its `created` or `rescheduled` event with no `to_value`). If there's no such event, it's the day the task was written. The list shows "12 days in Someday"; the detail panel shows "In Someday since 29 Nov · 12 days".
- **Ticking a Someday task done (or dropped) puts it on today's page.** It was finished today, and the list holds only open work. A `rescheduled` event records the move.
- **Where it's used:**
  - A **Someday page** at `/someday`, listed in the sidebar under Upcoming with a count. Today's page has a "Someday · N tasks" link next to the Upcoming link, which is how phones reach it. The page has "+ New task" (Someday is the default there), drag to reorder, and swipe left for Today / Pick day.
  - **Day pages:** swiping left now offers Tomorrow / Someday / Pick day.
  - **Detail panel:** "Move to Someday" for a task with a day; "Do today" or "Pick a day" for a Someday task.
  - **Composer:** a Someday chip next to Today / Tomorrow, and `>someday` / `>irgendwann` in the text.
  - **Past pages** mark a task that left for Someday as "moved → Someday", or "planned for Someday" if it was written there straight into Someday.
  - **Outdenting** a sub-task of a Someday task keeps it in Someday.
- **Search:** Someday tasks have no day (`day: null`). They're grouped under "Someday" after the dated results and open on the Someday page.
- **Markdown export:** Someday tasks go into `daybook/someday.md` instead of a day file.

### 2026-12-14: Work days and leave

Requested after using the app: work tasks left open on Friday were carried to Saturday, Sunday and Monday, and during leave work tasks cluttered the personal use of the app. Decided with you: **work days are Mon–Fri by default, with a picker in Settings**; leave is a **list of periods** you can plan ahead; work stays visible in **Search and Upcoming** during leave; on the first day back the **normal "Carried over" section** is enough.

- **Work spaces:** a space can be marked **Work space** in Settings (`spaces.is_work`, `PATCH /api/spaces/:id { work }`, owners only). Nothing is marked by default, including for existing users. The rules below only apply to work spaces.
- **Work days:** `users.work_days` (ISO weekdays, `'12345'` = Mon–Fri). `PATCH /api/me { workDays: [1..7] }`, at least one day. The Settings picker shows the seven weekdays as chips.
- **Leave:** table `leave_periods (user_id, start_day, end_day)`, with first and last day off inclusive. It belongs to the user and is never shared. `GET/POST /api/leave`, `DELETE /api/leave/:id`; `GET /api/me` includes `leave` (earliest first) and `workDays`. A public holiday is a one-day leave period.
- **Days off:** a day that is not a work day, or that falls in a leave period, is a day off for work spaces (`isWorkDay` in `src/shared/date.ts`).
  - **Rollover** on a day off skips tasks in work spaces. They stay on their day, and the next work day's rollover carries them in one step, with one `carried` event (Fri → Mon; 15 Dec → 4 Jan across a leave). Other spaces carry every day as before.
  - **Carry-on-save** (DECISIONS.md #5) follows the same rule: on a day off, a work task saved or reopened on an earlier page stays there.
- **Hiding during leave:** this is done in the browser only; the API returns everything.
  - On a day page whose day is in a leave period, work spaces are hidden: their entries, the space chips, the composer's space choice, the sidebar's spaces and counts, and the Upcoming/Someday link counts.
  - A banner says "On leave until …", with **Show work / Hide work** to peek; the choice lasts until the page reloads.
  - Nothing is hidden if every active space is a work space.
  - Search, Upcoming, Someday, Settings and export are unchanged.
- **Export and backup:** the JSON export includes `workDays`, each space's `work` flag and the leave periods. The nightly dump includes `leave_periods`.

### 2026-12-18: One add row; no leave banner

Requested after using the app: the leave banner took a lot of room on the phone, and the three "+ New …" links were spread over two sections. Decided with you: **remove the banner** and use **one row of three buttons, each an icon and a short word**.

- **Add row:** "Task", "Note" and "Log" (de: "Aufgabe", "Notiz", "Log") sit in one row under the day's tasks, on phone and desktop. Each button's accessible name is still the full "New task" / "New note" / "New log". The editor opens in place of the row, whatever its type, and the entry is saved to its own section. This replaces the "Where" bullet of the 2026-12-09 "+ New …" entry. The Someday page keeps its single "+ New task".
- **Notes and log** is only shown when the day has notes or logs. Its "No notes or log entries yet" line is gone.
- **Leave:** there's no banner and no Show work / Hide work toggle. Work spaces are simply hidden on leave days, and leave is changed in Settings. This replaces the banner bullet of the 2026-12-14 entry. Search, Upcoming and Someday still show work.

### 2026-12-18: Phone menu instead of the chips row

Requested after using the app: on the phone, the row with Search, Settings and the space chips took a full line, even during leave when only one space is shown. Decided with you: **the sidebar becomes a slide-in menu on the phone**, opened from a **top bar with ☰ on the left and the ‹ › day arrows on the right**. **Search goes in the menu too.**

- **Top bar (day page, phone):** ☰ on the left, ‹ › on the right. The date heading now has the full width below, so long dates don't wrap.
- **Menu:** the desktop sidebar component, sliding in from the left (`.sidebar.is-open`) over a backdrop. It holds Search (moved to the top on phones, without the ⌘K hint), the month calendar, Upcoming, Someday, the spaces with counts, tags and Settings. The backdrop, Esc or any navigation (including choosing a space filter) closes it.
- **Space filter:** set in the menu. While a filter is on, a chip such as "● Personal ✕" shows above the tasks and clears it with one tap. With no filter, nothing is shown, so the chips row is gone.
- **Desktop is unchanged.** Search, Upcoming, Someday and Settings keep their own back navigation on the phone.

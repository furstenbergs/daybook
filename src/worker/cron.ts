import { drizzle } from 'drizzle-orm/d1';
import { runBackup } from './backup';
import * as schema from './db/schema';
import type { Bindings } from './env';
import { purgeDeleted } from './repo/purge';
import { rolloverDueUsers } from './repo/rollover';
import { captureWeather } from './repo/weather';

/** UTC hour of the nightly jobs (cron triggers run in UTC). */
export const NIGHTLY_HOUR_UTC = 2;
const PURGE_AFTER_DAYS = 30;

/**
 * Hourly cron. Every run: carry-over for users whose local date changed, and
 * weather snapshots for users with a weather place.
 * At 02:00 UTC also: backup to R2, then purge entries soft-deleted > 30 days.
 */
export async function runCron(env: Bindings, now: Date) {
  const db = drizzle(env.DB, { schema });
  const rollover = await rolloverDueUsers(db, now);
  const result: Record<string, unknown> = { at: now.toISOString(), rollover };
  // Weather snapshots for days the app is not opened (and final values for yesterday).
  try {
    result.weather = await captureWeather(db, env, now);
  } catch (err) {
    result.weather = { error: String(err) };
  }
  if (now.getUTCHours() === NIGHTLY_HOUR_UTC) {
    // Backup first, so purged rows are still in last night's dump.
    result.backup = await runBackup(env.DB, env.BACKUPS, now);
    const cutoff = new Date(now.getTime() - PURGE_AFTER_DAYS * 86_400_000).toISOString();
    result.purged = await purgeDeleted(env.DB, cutoff);
  }
  console.log(JSON.stringify({ cron: result }));
  return result;
}

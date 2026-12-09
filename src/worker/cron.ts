import { drizzle } from 'drizzle-orm/d1';
import * as schema from './db/schema';
import type { Bindings } from './env';
import { rolloverDueUsers } from './repo/rollover';

/**
 * Hourly cron (cron triggers run in UTC). Each user's local midnight is
 * handled in code: anyone whose local date changed gets rolled over.
 * The nightly R2 backup joins this in M5.
 */
export async function runCron(env: Bindings, now: Date) {
  const db = drizzle(env.DB, { schema });
  const result = await rolloverDueUsers(db, now);
  console.log(JSON.stringify({ cron: 'rollover', at: now.toISOString(), ...result }));
  return result;
}

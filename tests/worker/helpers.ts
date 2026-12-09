import { env } from 'cloudflare:test';
import { drizzle } from 'drizzle-orm/d1';
import { app } from '../../src/worker/app';
import * as schema from '../../src/worker/db/schema';

/** Calls the API as `email` via the dev bypass (Access JWT path is unit-tested). */
export function as(email: string) {
  const devEnv = { ...env, ENVIRONMENT: 'development', DEV_USER_EMAIL: email };
  return (path: string, init: RequestInit = {}) =>
    app.request(
      `/api${path}`,
      { ...init, headers: { 'content-type': 'application/json', ...init.headers } },
      devEnv,
    );
}

export const testDb = () => drizzle(env.DB, { schema });

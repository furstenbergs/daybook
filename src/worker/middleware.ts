import { drizzle } from 'drizzle-orm/d1';
import { createMiddleware } from 'hono/factory';
import { todayIn } from '../shared/date';
import { verifyAccessJwt } from './access-jwt';
import * as schema from './db/schema';
import type { AppEnv } from './env';
import { unauthorized } from './errors';
import { rolloverUser } from './repo/rollover';
import { findOrCreateUser } from './repo/users';

/**
 * Identifies the caller. Production: a valid Cloudflare Access JWT is required.
 * Development: DEV_USER_EMAIL is used, but only when ENVIRONMENT=development.
 */
export const auth = createMiddleware<AppEnv>(async (c, next) => {
  const env = c.env;
  let email: string | null = null;

  if (env.ENVIRONMENT === 'development' && env.DEV_USER_EMAIL) {
    // Dev only: a header can pick another user, so e2e tests are isolated.
    email = (c.req.header('x-daybook-dev-user') || env.DEV_USER_EMAIL).toLowerCase();
  } else {
    const token = c.req.header('cf-access-jwt-assertion');
    if (!token || !env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) throw unauthorized();
    email = await verifyAccessJwt(token, {
      teamDomain: env.ACCESS_TEAM_DOMAIN,
      aud: env.ACCESS_AUD,
    });
    if (!email) throw unauthorized('Invalid Access token');
  }

  c.set('email', email);
  await next();
});

/** Loads (or creates on first sight) the signed-in user's row. */
export const loadUser = createMiddleware<AppEnv>(async (c, next) => {
  const db = drizzle(c.env.DB, { schema });
  c.set('db', db);
  const user = await findOrCreateUser(db, {
    email: c.get('email'),
    acceptLanguage: c.req.header('accept-language'),
    defaultSpaces: c.env.DEFAULT_SPACES,
  });
  // Lazy carry-over on the first request of a new local day (SPEC §6).
  const today = todayIn(user.timezone);
  if (user.lastRolloverDay !== today) {
    await rolloverUser(db, user);
    user.lastRolloverDay = today;
  }
  c.set('user', user);
  await next();
});

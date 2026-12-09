import { Hono } from 'hono';
import { type Me, patchMeSchema } from '../../shared/api';
import { isValidTimeZone, todayIn } from '../../shared/date';
import type { User } from '../db/schema';
import type { AppEnv } from '../env';
import { AppError, parse, readJson } from '../errors';
import { updateUser } from '../repo/users';

export function toMe(u: User): Me {
  return {
    id: u.id,
    email: u.email,
    displayName: u.displayName,
    timezone: u.timezone,
    locale: u.locale,
    theme: u.theme,
    today: todayIn(u.timezone),
  };
}

export const meRoutes = new Hono<AppEnv>()
  .get('/', (c) => c.json(toMe(c.get('user'))))
  .patch('/', async (c) => {
    const patch = parse(patchMeSchema, await readJson(c));
    if (patch.timezone && !isValidTimeZone(patch.timezone)) {
      throw new AppError(400, 'invalid_timezone', 'Unknown time zone');
    }
    const user = await updateUser(c.get('db'), c.get('user').id, patch);
    return c.json(toMe(user));
  });

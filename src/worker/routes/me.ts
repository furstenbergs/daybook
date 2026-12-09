import { Hono } from 'hono';
import { type Me, patchMeSchema } from '../../shared/api';
import { isValidTimeZone, todayIn } from '../../shared/date';
import type { WeatherPlace } from '../../shared/weather';
import type { User } from '../db/schema';
import type { AppEnv } from '../env';
import { AppError, parse, readJson } from '../errors';
import { updateUser } from '../repo/users';
import { getPlace, setPlace } from '../repo/weather';

export function toMe(u: User, weatherPlace: WeatherPlace | null): Me {
  return {
    id: u.id,
    email: u.email,
    displayName: u.displayName,
    timezone: u.timezone,
    locale: u.locale,
    theme: u.theme,
    today: todayIn(u.timezone),
    weatherPlace,
  };
}

export const meRoutes = new Hono<AppEnv>()
  .get('/', async (c) => {
    const user = c.get('user');
    return c.json(toMe(user, await getPlace(c.get('db'), user.id)));
  })
  .patch('/', async (c) => {
    const { weatherPlace, ...patch } = parse(patchMeSchema, await readJson(c));
    if (patch.timezone && !isValidTimeZone(patch.timezone)) {
      throw new AppError(400, 'invalid_timezone', 'Unknown time zone');
    }
    const db = c.get('db');
    const user = await updateUser(db, c.get('user').id, patch);
    if (weatherPlace !== undefined) await setPlace(db, user.id, weatherPlace);
    return c.json(toMe(user, await getPlace(db, user.id)));
  });

import { Hono } from 'hono';
import { createLeaveSchema, type LeaveDto, type Me, patchMeSchema } from '../../shared/api';
import { isValidTimeZone, todayIn } from '../../shared/date';
import type { WeatherPlace } from '../../shared/weather';
import type { User } from '../db/schema';
import type { AppEnv, Db } from '../env';
import { AppError, parse, readJson } from '../errors';
import { createLeave, deleteLeave, listLeave, parseWorkDays } from '../repo/leave';
import { updateUser } from '../repo/users';
import { getPlace, setPlace } from '../repo/weather';

export function toMe(u: User, weatherPlace: WeatherPlace | null, leave: LeaveDto[]): Me {
  return {
    id: u.id,
    email: u.email,
    displayName: u.displayName,
    timezone: u.timezone,
    locale: u.locale,
    theme: u.theme,
    today: todayIn(u.timezone),
    weatherPlace,
    workDays: parseWorkDays(u.workDays),
    leave,
  };
}

const loadMe = async (db: Db, user: User) =>
  toMe(user, await getPlace(db, user.id), await listLeave(db, user.id));

export const meRoutes = new Hono<AppEnv>()
  .get('/', async (c) => c.json(await loadMe(c.get('db'), c.get('user'))))
  .patch('/', async (c) => {
    const { weatherPlace, workDays, ...patch } = parse(patchMeSchema, await readJson(c));
    if (patch.timezone && !isValidTimeZone(patch.timezone)) {
      throw new AppError(400, 'invalid_timezone', 'Unknown time zone');
    }
    const db = c.get('db');
    const user = await updateUser(db, c.get('user').id, {
      ...patch,
      ...(workDays ? { workDays: workDays.join('') } : {}),
    });
    if (weatherPlace !== undefined) await setPlace(db, user.id, weatherPlace);
    return c.json(await loadMe(db, user));
  });

/** Leave / holiday periods of the signed-in user (never shared). */
export const leaveRoutes = new Hono<AppEnv>()
  .get('/', async (c) => c.json(await listLeave(c.get('db'), c.get('user').id)))
  .post('/', async (c) => {
    const input = parse(createLeaveSchema, await readJson(c));
    return c.json(await createLeave(c.get('db'), c.get('user').id, input), 201);
  })
  .delete('/:id', async (c) => {
    await deleteLeave(c.get('db'), c.get('user').id, c.req.param('id'));
    return c.body(null, 204);
  });

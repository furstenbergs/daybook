import { Hono } from 'hono';
import { isValidDay } from '../../shared/date';
import type { AppEnv } from '../env';
import { AppError } from '../errors';
import { getDay } from '../repo/entries';

export const dayRoutes = new Hono<AppEnv>().get('/:day', async (c) => {
  const day = c.req.param('day');
  if (!isValidDay(day)) throw new AppError(400, 'invalid_day', 'Day must be YYYY-MM-DD');
  const spaces = c.req.query('spaces')?.split(',').filter(Boolean) ?? null;
  return c.json(await getDay(c.get('db'), c.get('user'), day, spaces));
});

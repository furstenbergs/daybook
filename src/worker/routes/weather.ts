import { Hono } from 'hono';
import { z } from 'zod';
import { isValidDay } from '../../shared/date';
import type { AppEnv } from '../env';
import { AppError, parse } from '../errors';
import { getWeather, searchPlaces } from '../repo/weather';

export const weatherRoutes = new Hono<AppEnv>().get('/:day', async (c) => {
  const day = c.req.param('day');
  if (!isValidDay(day)) throw new AppError(400, 'invalid_day', 'Day must be YYYY-MM-DD');
  // null (not 404) when there is nothing to show: the chip simply stays away.
  return c.json(await getWeather(c.get('db'), c.env, c.get('user'), day));
});

const placesQuery = z.object({ q: z.string().trim().min(2).max(80) });

export const placeRoutes = new Hono<AppEnv>().get('/', async (c) => {
  const { q } = parse(placesQuery, c.req.query());
  try {
    return c.json(await searchPlaces(c.env, q, c.get('user').locale));
  } catch (err) {
    console.warn(JSON.stringify({ places: 'search failed', error: String(err) }));
    throw new AppError(502, 'upstream', 'Place search is not available right now');
  }
});

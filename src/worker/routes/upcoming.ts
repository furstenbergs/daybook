import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { parse } from '../errors';
import { getUpcoming } from '../repo/entries';

const query = z.object({ days: z.coerce.number().int().min(1).max(366).default(30) });

export const upcomingRoutes = new Hono<AppEnv>().get('/', async (c) => {
  const { days } = parse(query, c.req.query());
  return c.json(await getUpcoming(c.get('db'), c.get('user'), days));
});

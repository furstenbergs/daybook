import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { getSomeday } from '../repo/entries';

export const somedayRoutes = new Hono<AppEnv>().get('/', async (c) =>
  c.json(await getSomeday(c.get('db'), c.get('user'))),
);

import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { listSpaces } from '../repo/spaces';

export const spaceRoutes = new Hono<AppEnv>().get('/', async (c) =>
  c.json(await listSpaces(c.get('db'), c.get('user').id)),
);

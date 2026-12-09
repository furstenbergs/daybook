import { Hono } from 'hono';
import { searchQuerySchema } from '../../shared/api';
import type { AppEnv } from '../env';
import { parse } from '../errors';
import { listTags, search } from '../repo/search';

export const searchRoutes = new Hono<AppEnv>().get('/', async (c) => {
  const q = parse(searchQuerySchema, c.req.query());
  return c.json(await search(c.get('db'), c.get('user').id, q));
});

const tagsQuery = searchQuerySchema.pick({ spaces: true });

export const tagRoutes = new Hono<AppEnv>().get('/', async (c) => {
  const { spaces } = parse(tagsQuery, c.req.query());
  return c.json(await listTags(c.get('db'), c.get('user').id, spaces));
});

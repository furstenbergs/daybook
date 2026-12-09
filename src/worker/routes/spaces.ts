import { Hono } from 'hono';
import { z } from 'zod';
import { createSpaceSchema, patchSpaceSchema } from '../../shared/api';
import type { AppEnv } from '../env';
import { parse, readJson } from '../errors';
import { createSpace, deleteSpace, listSpaces, updateSpace } from '../repo/spaces';

const deleteQuery = z.object({
  moveTo: z
    .string()
    .regex(/^[0-9A-HJKMNP-TV-Z]{26}$/)
    .optional(),
});

export const spaceRoutes = new Hono<AppEnv>()
  .get('/', async (c) => c.json(await listSpaces(c.get('db'), c.get('user').id)))
  .post('/', async (c) => {
    const input = parse(createSpaceSchema, await readJson(c));
    return c.json(await createSpace(c.get('db'), c.get('user').id, input), 201);
  })
  .patch('/:id', async (c) => {
    const patch = parse(patchSpaceSchema, await readJson(c));
    return c.json(await updateSpace(c.get('db'), c.get('user').id, c.req.param('id'), patch));
  })
  .delete('/:id', async (c) => {
    const { moveTo } = parse(deleteQuery, c.req.query());
    await deleteSpace(c.get('db'), c.get('user').id, c.req.param('id'), moveTo);
    return c.body(null, 204);
  });

import { Hono } from 'hono';
import {
  createEntrySchema,
  followUpSchema,
  moveEntrySchema,
  patchEntrySchema,
} from '../../shared/api';
import { isValidDay } from '../../shared/date';
import type { AppEnv } from '../env';
import { AppError, parse, readJson } from '../errors';
import {
  createEntry,
  createFollowUp,
  deleteEntry,
  getEntryDetail,
  moveEntry,
  updateEntry,
} from '../repo/entries';

const checkDays = (...days: (string | null | undefined)[]) => {
  for (const d of days) {
    if (d && !isValidDay(d)) throw new AppError(400, 'invalid_day', `Invalid day ${d}`);
  }
};

export const entryRoutes = new Hono<AppEnv>()
  .post('/', async (c) => {
    const input = parse(createEntrySchema, await readJson(c));
    checkDays(input.day, input.plannedDay);
    return c.json(await createEntry(c.get('db'), c.get('user'), input), 201);
  })
  .get('/:id', async (c) =>
    c.json(await getEntryDetail(c.get('db'), c.get('user'), c.req.param('id'))),
  )
  .patch('/:id', async (c) => {
    const patch = parse(patchEntrySchema, await readJson(c));
    checkDays(patch.plannedDay, patch.onDay);
    return c.json(await updateEntry(c.get('db'), c.get('user'), c.req.param('id'), patch));
  })
  .delete('/:id', async (c) => {
    await deleteEntry(c.get('db'), c.get('user'), c.req.param('id'));
    return c.body(null, 204);
  })
  .post('/:id/follow-up', async (c) => {
    const input = parse(followUpSchema, await readJson(c));
    checkDays(input.plannedDay);
    const created = await createFollowUp(c.get('db'), c.get('user'), c.req.param('id'), input);
    return c.json(created, 201);
  })
  .post('/:id/move', async (c) => {
    const input = parse(moveEntrySchema, await readJson(c));
    return c.json(await moveEntry(c.get('db'), c.get('user'), c.req.param('id'), input));
  });

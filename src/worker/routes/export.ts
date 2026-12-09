import { Hono } from 'hono';
import { z } from 'zod';
import { todayIn } from '../../shared/date';
import type { AppEnv } from '../env';
import { parse } from '../errors';
import { exportJson, exportMarkdownZip } from '../repo/export';

const query = z.object({ format: z.enum(['md', 'json']).default('json') });

export const exportRoutes = new Hono<AppEnv>().get('/', async (c) => {
  const { format } = parse(query, c.req.query());
  const user = c.get('user');
  const name = `daybook-${todayIn(user.timezone)}`;
  if (format === 'json') {
    c.header('Content-Disposition', `attachment; filename="${name}.json"`);
    return c.json(await exportJson(c.get('db'), user));
  }
  const zip = await exportMarkdownZip(c.get('db'), user);
  return c.body(zip as Uint8Array<ArrayBuffer>, 200, {
    'Content-Type': 'application/zip',
    'Content-Disposition': `attachment; filename="${name}-markdown.zip"`,
  });
});

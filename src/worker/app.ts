import { Hono } from 'hono';
import type { AppEnv } from './env';
import { errorResponse, notFound } from './errors';
import { auth, loadUser } from './middleware';
import { dayRoutes } from './routes/days';
import { entryRoutes } from './routes/entries';
import { exportRoutes } from './routes/export';
import { leaveRoutes, meRoutes } from './routes/me';
import { searchRoutes, tagRoutes } from './routes/search';
import { somedayRoutes } from './routes/someday';
import { spaceRoutes } from './routes/spaces';
import { upcomingRoutes } from './routes/upcoming';
import { placeRoutes, weatherRoutes } from './routes/weather';

// Runtime-agnostic Hono app. Worker specifics stay in ./index.ts.
export const app = new Hono<AppEnv>().basePath('/api');

app.use('*', async (c, next) => {
  await next();
  c.header('Cache-Control', 'no-store');
});
app.use('*', auth, loadUser);

app.route('/me', meRoutes);
app.route('/leave', leaveRoutes);
app.route('/spaces', spaceRoutes);
app.route('/days', dayRoutes);
app.route('/entries', entryRoutes);
app.route('/upcoming', upcomingRoutes);
app.route('/someday', somedayRoutes);
app.route('/search', searchRoutes);
app.route('/tags', tagRoutes);
app.route('/export', exportRoutes);
app.route('/weather', weatherRoutes);
app.route('/places', placeRoutes);

app.notFound((c) => errorResponse(c, notFound('No such endpoint')));
app.onError((err, c) => errorResponse(c, err));

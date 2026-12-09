import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import type { ApiError, Me, SpaceDto } from '../../src/shared/api';
import { app } from '../../src/worker/app';
import { as } from './helpers';

describe('auth', () => {
  it('rejects requests without an Access JWT in production', async () => {
    const res = await app.request('/api/me', {}, { ...env, ENVIRONMENT: 'production' });
    expect(res.status).toBe(401);
    const body = (await res.json()) as ApiError;
    expect(body.error.code).toBe('unauthorized');
  });

  it('ignores DEV_USER_EMAIL unless ENVIRONMENT=development', async () => {
    const res = await app.request(
      '/api/me',
      {},
      { ...env, ENVIRONMENT: 'production', DEV_USER_EMAIL: 'sneaky@example.com' },
    );
    expect(res.status).toBe(401);
  });

  it('ignores the dev user header outside development', async () => {
    const res = await app.request(
      '/api/me',
      { headers: { 'x-daybook-dev-user': 'sneaky@example.com' } },
      { ...env, ENVIRONMENT: 'production', DEV_USER_EMAIL: 'dev@example.com' },
    );
    expect(res.status).toBe(401);
  });

  it('rejects a forged Access header', async () => {
    const res = await app.request(
      '/api/me',
      { headers: { 'cf-access-jwt-assertion': 'forged.token.value' } },
      { ...env, ENVIRONMENT: 'production', ACCESS_TEAM_DOMAIN: 'x.cloudflareaccess.com' },
    );
    expect(res.status).toBe(401);
  });
});

describe('GET /api/me', () => {
  it('creates the user with default spaces on first sight, once', async () => {
    const call = as('New@Example.com');
    const [a, b] = await Promise.all([call('/me'), call('/me')]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    const me = (await a.json()) as Me;
    expect(me.email).toBe('new@example.com');
    expect(me.timezone).toBe('Europe/Zurich');
    expect(me.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const spaces = (await (await call('/spaces')).json()) as SpaceDto[];
    expect(spaces.map((s) => s.name)).toEqual(['Work', 'Personal']);
    expect(spaces.every((s) => s.role === 'owner')).toBe(true);
  });

  it('picks German from Accept-Language for new users', async () => {
    const res = await as('de@example.com')('/me', { headers: { 'accept-language': 'de-CH,de' } });
    expect(((await res.json()) as Me).locale).toBe('de');
  });
});

describe('PATCH /api/me', () => {
  it('updates locale, theme and time zone', async () => {
    const call = as('patch@example.com');
    const res = await call('/me', {
      method: 'PATCH',
      body: JSON.stringify({ locale: 'de', theme: 'dark', timezone: 'America/New_York' }),
    });
    expect(res.status).toBe(200);
    const me = (await res.json()) as Me;
    expect(me).toMatchObject({ locale: 'de', theme: 'dark', timezone: 'America/New_York' });
  });

  it('rejects invalid input with consistent error JSON', async () => {
    const call = as('bad@example.com');
    for (const body of [{ theme: 'neon' }, { timezone: 'Mars/Olympus' }, { email: 'x@y.z' }]) {
      const res = await call('/me', { method: 'PATCH', body: JSON.stringify(body) });
      expect(res.status).toBe(400);
      expect(((await res.json()) as ApiError).error.code).toMatch(/^invalid_/);
    }
    const notJson = await call('/me', { method: 'PATCH', body: '{' });
    expect(notJson.status).toBe(400);
  });
});

describe('unknown routes', () => {
  it('return JSON 404', async () => {
    const res = await as('x@example.com')('/nope');
    expect(res.status).toBe(404);
    expect(((await res.json()) as ApiError).error.code).toBe('not_found');
  });
});

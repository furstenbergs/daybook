import { describe, expect, it } from 'vitest';
import type { ApiError, EntryDto, Me, SearchDto, SpaceDto } from '../../src/shared/api';
import { spaceMembers } from '../../src/worker/db/schema';
import { as, testDb } from './helpers';

async function user(email: string) {
  const call = as(email);
  const me = (await (await call('/me')).json()) as Me;
  const json = async <T>(path: string, method = 'GET', body?: unknown) => {
    const res = await call(path, {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: (res.status === 204 ? null : await res.json()) as T };
  };
  const spaces = async () => (await json<SpaceDto[]>('/spaces')).body;
  const add = async (spaceId: string, body: string) =>
    (await json<EntryDto>('/entries', 'POST', { type: 'task', spaceId, body, day: me.today })).body;
  return { me, json, spaces, add };
}

describe('space management', () => {
  it('adds, renames, recolours, archives and restores', async () => {
    const u = await user('sp-crud@example.com');
    const created = await u.json<SpaceDto>('/spaces', 'POST', {
      name: ' Mobixone ',
      colour: 'orange',
    });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      name: 'Mobixone',
      colour: 'orange',
      role: 'owner',
      entryCount: 0,
    });
    expect((await u.spaces()).map((s) => s.name)).toEqual(['Work', 'Personal', 'Mobixone']);

    const id = created.body.id;
    const renamed = await u.json<SpaceDto>(`/spaces/${id}`, 'PATCH', {
      name: 'Yola Media',
      colour: 'purple',
    });
    expect(renamed.body).toMatchObject({ name: 'Yola Media', colour: 'purple' });
    const archived = await u.json<SpaceDto>(`/spaces/${id}`, 'PATCH', { archived: true });
    expect(archived.body.archivedAt).toBeTruthy();
    const restored = await u.json<SpaceDto>(`/spaces/${id}`, 'PATCH', { archived: false });
    expect(restored.body.archivedAt).toBeNull();

    for (const bad of [
      { name: '' },
      { colour: 'neon' },
      { name: 'x'.repeat(41) },
      { role: 'owner' },
    ]) {
      expect((await u.json(`/spaces/${id}`, 'PATCH', bad)).status).toBe(400);
    }
  });

  it('keeps at least one active space', async () => {
    const u = await user('sp-last@example.com');
    const [work, personal] = (await u.spaces()) as [SpaceDto, SpaceDto];
    expect((await u.json(`/spaces/${work.id}`, 'PATCH', { archived: true })).status).toBe(200);
    const res = await u.json<ApiError>(`/spaces/${personal.id}`, 'PATCH', { archived: true });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('last_space');
    expect((await u.json(`/spaces/${personal.id}`, 'DELETE')).status).toBe(400);
  });

  it('deletes an empty space; a non-empty one only with "move entries to"', async () => {
    const u = await user('sp-del@example.com');
    const [work, personal] = (await u.spaces()) as [SpaceDto, SpaceDto];
    const extra = (
      await u.json<SpaceDto>('/spaces', 'POST', { name: 'Old client', colour: 'teal' })
    ).body;
    const a = await u.add(extra.id, 'Invoice #billing #oldclient');
    await u.add(extra.id, 'Second task');
    await u.add(work.id, 'Work task #billing');

    const blocked = await u.json<ApiError>(`/spaces/${extra.id}`, 'DELETE');
    expect(blocked.status).toBe(409);
    expect(blocked.body.error).toMatchObject({ code: 'space_not_empty', details: { count: 2 } });
    expect((await u.json(`/spaces/${extra.id}?moveTo=${extra.id}`, 'DELETE')).status).toBe(400);

    expect((await u.json(`/spaces/${extra.id}?moveTo=${work.id}`, 'DELETE')).status).toBe(204);
    const after = await u.spaces();
    expect(after.map((s) => s.name)).toEqual(['Work', 'Personal']);
    expect(after[0]?.entryCount).toBe(3);
    const moved = (await u.json<{ entry: EntryDto }>(`/entries/${a.id}`)).body.entry;
    expect(moved.spaceId).toBe(work.id);
    // Tags merged by name: #billing now finds both, #oldclient moved along.
    expect((await u.json<SearchDto>('/search?tags=billing')).body.results).toHaveLength(2);
    expect(
      (await u.json<SearchDto>(`/search?tags=oldclient&spaces=${work.id}`)).body.results,
    ).toHaveLength(1);

    // Empty (only a deleted entry): deletes without a target, purging the deleted entry.
    const empty = (await u.json<SpaceDto>('/spaces', 'POST', { name: 'Tmp', colour: 'red' })).body;
    const gone = await u.add(empty.id, 'Soon deleted');
    await u.json(`/entries/${gone.id}`, 'DELETE');
    expect((await u.json(`/spaces/${empty.id}`, 'DELETE')).status).toBe(204);
    expect(personal.id).toBeTruthy();
  });

  it('only owners manage a space; others cannot even see it', async () => {
    const owner = await user('sp-owner@example.com');
    const editor = await user('sp-editor@example.com');
    const stranger = await user('sp-stranger@example.com');
    const [shared] = (await owner.spaces()) as [SpaceDto];
    await testDb().insert(spaceMembers).values({
      spaceId: shared.id,
      userId: editor.me.id,
      role: 'editor',
      addedAt: new Date().toISOString(),
    });
    expect((await editor.json(`/spaces/${shared.id}`, 'PATCH', { name: 'Mine' })).status).toBe(403);
    expect((await editor.json(`/spaces/${shared.id}`, 'DELETE')).status).toBe(403);
    expect((await stranger.json(`/spaces/${shared.id}`, 'PATCH', { name: 'Mine' })).status).toBe(
      404,
    );
    expect((await stranger.json(`/spaces/${shared.id}`, 'DELETE')).status).toBe(404);
    // Moving entries into a space you cannot write to is refused.
    const [own] = (await stranger.spaces()) as [SpaceDto];
    await stranger.add(own.id, 'x');
    const extra = (await stranger.json<SpaceDto>('/spaces', 'POST', { name: 'S', colour: 'red' }))
      .body;
    await stranger.add(extra.id, 'y');
    expect((await stranger.json(`/spaces/${extra.id}?moveTo=${shared.id}`, 'DELETE')).status).toBe(
      404,
    );
  });
});

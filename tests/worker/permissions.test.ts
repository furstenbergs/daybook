import { describe, expect, it } from 'vitest';
import type { SpaceDto } from '../../src/shared/api';
import { spaceMembers } from '../../src/worker/db/schema';
import { AppError } from '../../src/worker/errors';
import { memberSpaceIds, requireSpaceRole } from '../../src/worker/repo/access';
import { as, testDb } from './helpers';

async function setup() {
  const alice = as('alice@example.com');
  const bob = as('bob@example.com');
  const aliceMe = (await (await alice('/me')).json()) as { id: string };
  const bobMe = (await (await bob('/me')).json()) as { id: string };
  const aliceSpaces = (await (await alice('/spaces')).json()) as SpaceDto[];
  const bobSpaces = (await (await bob('/spaces')).json()) as SpaceDto[];
  return { aliceMe, bobMe, aliceSpaces, bobSpaces };
}

const status = (p: Promise<unknown>) =>
  p.then(
    () => 'ok',
    (e: unknown) => (e instanceof AppError ? e.status : 'other'),
  );

describe('space permissions', () => {
  it("a user never sees another user's spaces", async () => {
    const { aliceSpaces, bobSpaces } = await setup();
    const aliceIds = new Set(aliceSpaces.map((s) => s.id));
    expect(bobSpaces.some((s) => aliceIds.has(s.id))).toBe(false);
  });

  it('requireSpaceRole: 404 for non-members, role checks for members', async () => {
    const db = testDb();
    const { aliceMe, bobMe, aliceSpaces } = await setup();
    const space = aliceSpaces[0] as SpaceDto;

    expect(await status(requireSpaceRole(db, aliceMe.id, space.id, 'owner'))).toBe('ok');
    expect(await status(requireSpaceRole(db, bobMe.id, space.id, 'viewer'))).toBe(404);
    expect(await status(requireSpaceRole(db, bobMe.id, 'nonexistent', 'viewer'))).toBe(404);

    // Share as viewer: Bob may read but not write.
    await db.insert(spaceMembers).values({
      spaceId: space.id,
      userId: bobMe.id,
      role: 'viewer',
      addedAt: new Date().toISOString(),
    });
    expect(await status(requireSpaceRole(db, bobMe.id, space.id, 'viewer'))).toBe('ok');
    expect(await status(requireSpaceRole(db, bobMe.id, space.id, 'editor'))).toBe(403);

    const readable = (await memberSpaceIds(db, bobMe.id, 'viewer')).map((r) => r.id);
    const writable = (await memberSpaceIds(db, bobMe.id, 'editor')).map((r) => r.id);
    expect(readable).toContain(space.id);
    expect(writable).not.toContain(space.id);
  });
});

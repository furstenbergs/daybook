import { eq } from 'drizzle-orm';
import { generateNKeysBetween } from 'fractional-indexing';
import { ulid } from 'ulidx';
import { type Locale, SPACE_COLOURS, type SpaceColour } from '../../shared/api';
import { spaceMembers, spaces, type User, users } from '../db/schema';
import type { Db } from '../env';

export const FALLBACK_DEFAULT_SPACES: { name: string; colour: SpaceColour }[] = [
  { name: 'Work', colour: 'blue' },
  { name: 'Personal', colour: 'green' },
];

/** Parses the DEFAULT_SPACES var, e.g. "Work:blue,Personal:green". */
export function parseDefaultSpaces(raw: string | undefined) {
  const parsed = (raw ?? '')
    .split(',')
    .map((part) => {
      const [name = '', colour = ''] = part.split(':').map((s) => s.trim());
      return { name, colour: colour as SpaceColour };
    })
    .filter((s) => s.name && (SPACE_COLOURS as readonly string[]).includes(s.colour));
  return parsed.length ? parsed : FALLBACK_DEFAULT_SPACES;
}

export function localeFromAcceptLanguage(header: string | undefined): Locale {
  const first = header?.split(',')[0]?.trim().toLowerCase() ?? '';
  return first.startsWith('de') ? 'de' : 'en';
}

export async function findOrCreateUser(
  db: Db,
  opts: { email: string; acceptLanguage?: string; defaultSpaces?: string },
): Promise<User> {
  const existing = await db.select().from(users).where(eq(users.email, opts.email)).get();
  if (existing) return existing;

  const now = new Date().toISOString();
  const id = ulid();
  // ON CONFLICT DO NOTHING: two first requests racing must not both seed spaces.
  const inserted = await db
    .insert(users)
    .values({
      id,
      email: opts.email,
      locale: localeFromAcceptLanguage(opts.acceptLanguage),
      createdAt: now,
    })
    .onConflictDoNothing({ target: users.email })
    .returning()
    .get();

  if (!inserted) {
    const winner = await db.select().from(users).where(eq(users.email, opts.email)).get();
    if (!winner) throw new Error('user insert lost race but no row found');
    return winner;
  }

  const seeds = parseDefaultSpaces(opts.defaultSpaces);
  const positions = generateNKeysBetween(null, null, seeds.length);
  const rows = seeds.map((s, i) => ({
    id: ulid(),
    name: s.name,
    colour: s.colour,
    ownerId: id,
    position: positions[i] as string,
    createdAt: now,
  }));
  await db.batch([
    db.insert(spaces).values(rows),
    db
      .insert(spaceMembers)
      .values(
        rows.map((r) => ({ spaceId: r.id, userId: id, role: 'owner' as const, addedAt: now })),
      ),
  ]);
  return inserted;
}

export async function updateUser(
  db: Db,
  userId: string,
  patch: Partial<Pick<User, 'locale' | 'theme' | 'timezone' | 'workDays'>>,
): Promise<User> {
  if (Object.keys(patch).length === 0) {
    const u = await db.select().from(users).where(eq(users.id, userId)).get();
    if (!u) throw new Error('user vanished');
    return u;
  }
  const u = await db.update(users).set(patch).where(eq(users.id, userId)).returning().get();
  if (!u) throw new Error('user vanished');
  return u;
}

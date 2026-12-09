import { z } from 'zod';

// Shared API contracts (Zod schemas + inferred types) used by worker and web.

export const LOCALES = ['en', 'de'] as const;
export const THEMES = ['system', 'light', 'dark'] as const;
export const SPACE_COLOURS = ['blue', 'orange', 'green', 'purple', 'teal', 'red', 'grey'] as const;
export const ROLES = ['owner', 'editor', 'viewer'] as const;

export type Locale = (typeof LOCALES)[number];
export type Theme = (typeof THEMES)[number];
export type SpaceColour = (typeof SPACE_COLOURS)[number];
export type Role = (typeof ROLES)[number];

export const meSchema = z.object({
  id: z.string(),
  email: z.string(),
  displayName: z.string().nullable(),
  timezone: z.string(),
  locale: z.enum(LOCALES),
  theme: z.enum(THEMES),
  today: z.string(),
});
export type Me = z.infer<typeof meSchema>;

export const patchMeSchema = z
  .object({
    locale: z.enum(LOCALES),
    theme: z.enum(THEMES),
    timezone: z.string().min(1).max(64),
  })
  .partial()
  .strict();
export type PatchMe = z.infer<typeof patchMeSchema>;

export const spaceSchema = z.object({
  id: z.string(),
  name: z.string(),
  colour: z.enum(SPACE_COLOURS),
  position: z.string(),
  role: z.enum(ROLES),
  archivedAt: z.string().nullable(),
});
export type SpaceDto = z.infer<typeof spaceSchema>;

export type ApiError = {
  error: { code: string; message: string; details?: unknown };
};

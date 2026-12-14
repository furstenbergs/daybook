import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ulid } from 'ulidx';
import type {
  CreateEntry,
  CreateLeave,
  CreateSpace,
  DayDto,
  EntryDetailDto,
  EntryDto,
  FollowUp,
  LeaveDto,
  Me,
  MoveEntry,
  PatchEntry,
  PatchMe,
  PatchSpace,
  SearchDto,
  SomedayDto,
  SpaceDto,
  TagDto,
  UpcomingDto,
} from '../../shared/api';
import type { WeatherDto, WeatherPlace } from '../../shared/weather';
import { api } from './api';
import { addChild, removeFromDay, reorderSiblings, updateInDay } from './tree';

export const useMe = () => useQuery({ queryKey: ['me'], queryFn: () => api<Me>('/me') });

export const useSpaces = () =>
  useQuery({ queryKey: ['spaces'], queryFn: () => api<SpaceDto[]>('/spaces') });

/** Optimistic: settings apply instantly, rolled back if the server rejects them. */
export function usePatchMe() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: PatchMe) =>
      api<Me>('/me', { method: 'PATCH', body: JSON.stringify(patch) }),
    onMutate: async (patch) => {
      await qc.cancelQueries({ queryKey: ['me'] });
      const prev = qc.getQueryData<Me>(['me']);
      if (prev) qc.setQueryData<Me>(['me'], { ...prev, ...patch });
      return { prev };
    },
    onError: (_err, _patch, ctx) => {
      if (ctx?.prev) qc.setQueryData(['me'], ctx.prev);
    },
    onSuccess: (me, patch) => {
      qc.setQueryData(['me'], me);
      // Another place (or none) or another time zone: cached weather is wrong now.
      if (patch.weatherPlace !== undefined || patch.timezone) {
        qc.removeQueries({ queryKey: ['weather'] });
      }
    },
  });
}

/** Leave periods live on `me`; a change also changes what day pages hide. */
function useLeaveMutation<T>(fn: (input: T) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['me'] });
    },
  });
}

export const useCreateLeave = () =>
  useLeaveMutation((input: CreateLeave) =>
    api<LeaveDto>('/leave', { method: 'POST', body: JSON.stringify(input) }),
  );

export const useDeleteLeave = () =>
  useLeaveMutation((id: string) => api<null>(`/leave/${id}`, { method: 'DELETE' }));

// ---------- Days and entries ----------

/** The day data is fetched unfiltered; the space filter is applied client-side. */
export const dayKey = (day: string) => ['day', day] as const;

export const useDay = (day: string) =>
  useQuery({
    queryKey: dayKey(day),
    queryFn: () => api<DayDto>(`/days/${day}`),
    enabled: day !== '',
  });

export const useTags = () =>
  useQuery({ queryKey: ['tags'], queryFn: () => api<TagDto[]>('/tags') });

/** Search; params as in GET /api/search. Keeps showing old results while typing. */
export const useSearch = (params: URLSearchParams, enabled: boolean) =>
  useQuery({
    queryKey: ['search', params.toString()],
    queryFn: () => api<SearchDto>(`/search?${params}`),
    enabled,
    placeholderData: (prev) => prev,
  });

/** The day's weather snapshot, or null. Refreshed at most every 30 minutes on the client. */
export const useWeather = (day: string, enabled: boolean) =>
  useQuery({
    queryKey: ['weather', day],
    queryFn: () => api<WeatherDto | null>(`/weather/${day}`),
    enabled,
    staleTime: 30 * 60 * 1000,
  });

/** Place search for the weather setting (proxied by the Worker). */
export const usePlaces = (q: string) =>
  useQuery({
    queryKey: ['places', q],
    queryFn: () => api<WeatherPlace[]>(`/places?q=${encodeURIComponent(q)}`),
    enabled: q.trim().length >= 2,
    placeholderData: (prev) => prev,
  });

export const useUpcoming = () =>
  useQuery({ queryKey: ['upcoming'], queryFn: () => api<UpcomingDto>('/upcoming?days=30') });

export const useSomeday = () =>
  useQuery({ queryKey: ['someday'], queryFn: () => api<SomedayDto>('/someday') });

export const useEntry = (id: string | null) =>
  useQuery({
    queryKey: ['entry', id],
    queryFn: () => api<EntryDetailDto>(`/entries/${id}`),
    enabled: Boolean(id),
  });

const ENTRY_MUTATION = ['entry-write'] as const;

/**
 * Shared optimistic-update plumbing for entry writes.
 *
 * Saves can overlap (type fast, tick while a save is in flight). Rules:
 * - onMutate applies the change to every cached day at once and cancels any
 *   running day refetch, whose result could be older than this change.
 * - Only the last write to settle refetches. A refetch while other writes are
 *   still in flight can read the database before they commit and wipe their
 *   optimistic rows; that happened on slow CI runners.
 * - On error the final refetch restores the server truth (no snapshot
 *   rollback, which would also undo other writes' optimistic changes).
 */
function useEntryMutation<V>(
  mutationFn: (v: V) => Promise<unknown>,
  update: (day: DayDto, v: V) => DayDto,
) {
  const qc = useQueryClient();
  return useMutation<unknown, Error, V>({
    mutationKey: ENTRY_MUTATION,
    mutationFn,
    onMutate: (v) => {
      // Don't await: the optimistic update must land before the next paint.
      void qc.cancelQueries({ queryKey: ['day'] });
      for (const [key, data] of qc.getQueriesData<DayDto>({ queryKey: ['day'] })) {
        if (data) qc.setQueryData(key, update(data, v));
      }
    },
    onSettled: () => {
      // This write still counts as pending here, so 1 means "the last one".
      if (qc.isMutating({ mutationKey: ENTRY_MUTATION }) > 1) return;
      void qc.invalidateQueries({ queryKey: ['day'] });
      void qc.invalidateQueries({ queryKey: ['entry'] });
      void qc.invalidateQueries({ queryKey: ['upcoming'] });
      void qc.invalidateQueries({ queryKey: ['someday'] });
      void qc.invalidateQueries({ queryKey: ['search'] });
      void qc.invalidateQueries({ queryKey: ['tags'] });
      // Entry counts per space (settings).
      void qc.invalidateQueries({ queryKey: ['spaces'] });
    },
  });
}

export type NewEntry = Omit<CreateEntry, 'id'> & { id?: string };

export function useCreateEntry() {
  const mutation = useEntryMutation(
    (input: CreateEntry) =>
      api<EntryDto>('/entries', { method: 'POST', body: JSON.stringify(input) }),
    (day, input) => {
      const now = new Date().toISOString();
      const isTask = input.type === 'task';
      const optimistic: EntryDto = {
        id: input.id as string,
        spaceId: input.spaceId,
        parentId: input.parentId ?? null,
        type: input.type,
        body: input.body,
        status: isTask ? 'open' : null,
        originDay: input.day,
        plannedDay:
          isTask && !input.parentId && !input.someday ? (input.plannedDay ?? input.day) : null,
        time: input.time ?? null,
        position: '￿',
        important: Boolean(input.important),
        followsUpId: null,
        completedAt: null,
        createdAt: now,
        updatedAt: now,
        doingSince: null,
        somedaySince: null,
        carried: false,
        departed: null,
        children: [],
      };
      if (input.parentId) return addChild(day, input.parentId, optimistic);
      if (isTask) {
        return optimistic.plannedDay === day.day
          ? { ...day, tasks: [...day.tasks, optimistic] }
          : day;
      }
      return input.day === day.day ? { ...day, notes: [...day.notes, optimistic] } : day;
    },
  );
  return {
    ...mutation,
    /** Creates with a client-side ULID so the optimistic row keeps its id. */
    create: (input: NewEntry) => {
      const id = input.id ?? ulid();
      mutation.mutate({ ...input, id });
      return id;
    },
  };
}

export function usePatchEntry() {
  return useEntryMutation(
    ({ id, patch }: { id: string; patch: PatchEntry }) =>
      api<EntryDetailDto>(`/entries/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
    (day, { id, patch }) => {
      // Rescheduled away from this day (or to Someday): drop it from the list.
      if (patch.plannedDay !== undefined && patch.plannedDay !== day.day) {
        const top = [...day.carried, ...day.tasks].some((t) => t.id === id);
        if (top) return removeFromDay(day, id);
      }
      const { onDay: _onDay, ...fields } = patch;
      return updateInDay(day, id, (e) => ({
        ...e,
        ...fields,
        completedAt:
          patch.status === undefined
            ? e.completedAt
            : patch.status === 'done'
              ? new Date().toISOString()
              : null,
      }));
    },
  );
}

export function useDeleteEntry() {
  return useEntryMutation(
    (id: string) => api<null>(`/entries/${id}`, { method: 'DELETE' }),
    (day, id) => removeFromDay(day, id),
  );
}

export function useMoveEntry() {
  return useEntryMutation(
    ({ id, move }: { id: string; move: MoveEntry; afterIdForCache?: string | null }) =>
      api<EntryDetailDto>(`/entries/${id}/move`, { method: 'POST', body: JSON.stringify(move) }),
    (day, { id, afterIdForCache }) =>
      afterIdForCache === undefined
        ? day
        : {
            ...day,
            carried: reorderSiblings(day.carried, id, afterIdForCache),
            tasks: reorderSiblings(day.tasks, id, afterIdForCache),
            notes: reorderSiblings(day.notes, id, afterIdForCache),
          },
  );
}

/** Follow-up (SPEC T-12): a new linked task on a later day. */
export function useFollowUp() {
  return useEntryMutation(
    ({ id, input }: { id: string; input: FollowUp }) =>
      api<EntryDto>(`/entries/${id}/follow-up`, { method: 'POST', body: JSON.stringify(input) }),
    (day) => day,
  );
}

// ---------- Spaces (settings) ----------

/** Space changes affect most views: refetch everything that shows spaces or entries. */
function useSpaceMutation<V>(fn: (v: V) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSettled: () => {
      for (const key of ['spaces', 'day', 'upcoming', 'someday', 'search', 'tags', 'entry']) {
        void qc.invalidateQueries({ queryKey: [key] });
      }
    },
  });
}

export const useCreateSpace = () =>
  useSpaceMutation((input: CreateSpace) =>
    api<SpaceDto>('/spaces', { method: 'POST', body: JSON.stringify(input) }),
  );

export const usePatchSpace = () =>
  useSpaceMutation(({ id, patch }: { id: string; patch: PatchSpace }) =>
    api<SpaceDto>(`/spaces/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  );

export const useDeleteSpace = () =>
  useSpaceMutation(({ id, moveTo }: { id: string; moveTo?: string }) =>
    api<null>(`/spaces/${id}${moveTo ? `?moveTo=${moveTo}` : ''}`, { method: 'DELETE' }),
  );

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ulid } from 'ulidx';
import type {
  CreateEntry,
  DayDto,
  EntryDetailDto,
  EntryDto,
  Me,
  MoveEntry,
  PatchEntry,
  PatchMe,
  SpaceDto,
} from '../../shared/api';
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
    onSuccess: (me) => qc.setQueryData(['me'], me),
  });
}

// ---------- Days and entries ----------

/** The day data is fetched unfiltered; the space filter is applied client-side. */
export const dayKey = (day: string) => ['day', day] as const;

export const useDay = (day: string) =>
  useQuery({ queryKey: dayKey(day), queryFn: () => api<DayDto>(`/days/${day}`) });

export const useEntry = (id: string | null) =>
  useQuery({
    queryKey: ['entry', id],
    queryFn: () => api<EntryDetailDto>(`/entries/${id}`),
    enabled: Boolean(id),
  });

type Ctx = { snapshots: [readonly unknown[], DayDto | undefined][] };

/**
 * Shared optimistic-update plumbing: apply `update` to every cached day,
 * roll back on error, refetch days and the open entry when settled.
 */
function useEntryMutation<V>(
  mutationFn: (v: V) => Promise<unknown>,
  update: (day: DayDto, v: V) => DayDto,
) {
  const qc = useQueryClient();
  return useMutation<unknown, Error, V, Ctx>({
    mutationFn,
    onMutate: (v) => {
      // Don't await: the optimistic update must land before the next paint.
      // revert:false keeps an in-flight refetch from undoing it.
      void qc.cancelQueries({ queryKey: ['day'] }, { revert: false });
      const snapshots = qc.getQueriesData<DayDto>({ queryKey: ['day'] });
      for (const [key, data] of snapshots) if (data) qc.setQueryData(key, update(data, v));
      return { snapshots };
    },
    onError: (_e, _v, ctx) => {
      for (const [key, data] of ctx?.snapshots ?? []) qc.setQueryData(key, data);
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['day'] });
      void qc.invalidateQueries({ queryKey: ['entry'] });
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
        plannedDay: isTask && !input.parentId ? (input.plannedDay ?? input.day) : null,
        time: input.time ?? null,
        position: '￿',
        important: Boolean(input.important),
        followsUpId: null,
        completedAt: null,
        createdAt: now,
        updatedAt: now,
        doingSince: null,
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
      // Rescheduled away from this day: drop it from the list.
      if (patch.plannedDay && patch.plannedDay !== day.day) {
        const top = day.tasks.some((t) => t.id === id);
        if (top) return removeFromDay(day, id);
      }
      return updateInDay(day, id, (e) => ({
        ...e,
        ...patch,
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
            tasks: reorderSiblings(day.tasks, id, afterIdForCache),
            notes: reorderSiblings(day.notes, id, afterIdForCache),
          },
  );
}

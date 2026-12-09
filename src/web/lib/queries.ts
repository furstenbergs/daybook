import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Me, PatchMe, SpaceDto } from '../../shared/api';
import { api } from './api';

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

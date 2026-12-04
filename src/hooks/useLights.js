import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/endpoints';
import { usePollInterval } from './useDevices';
import { qk } from './keys';

/**
 * Every light of the user: `[{id, device_id, channel, name, room, on}]`. Pass `enabled: false` while the user
 * has no switch board, so the endpoint isn't asked for nothing.
 */
export function useLights({ enabled = true } = {}) {
  const refetchInterval = usePollInterval(15_000);
  return useQuery({ queryKey: qk.lights, queryFn: api.lights, refetchInterval, enabled });
}

/** Apply `fn(light) → light` to the lights matching `match`. */
export function patchLights(qc, match, fn) {
  qc.setQueryData(qk.lights, (list) => (Array.isArray(list) ? list.map((l) => (match(l) ? fn(l) : l)) : list));
}

/**
 * Switch, rename or move a light: `mutate({id, on?, name?, room?})`. Optimistic; on error only that light
 * goes back, so a failed toggle doesn't undo another one made meanwhile.
 */
export function useUpdateLight() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...patch }) => api.updateLight(id, patch),
    onMutate: async ({ id, ...patch }) => {
      await qc.cancelQueries({ queryKey: qk.lights });
      const prev = qc.getQueryData(qk.lights)?.find((l) => l.id === id);
      patchLights(qc, (l) => l.id === id, (l) => ({ ...l, ...patch }));
      return { prev };
    },
    onError: (_e, { id }, ctx) => ctx?.prev && patchLights(qc, (l) => l.id === id, () => ctx.prev),
    onSuccess: (light) => light && patchLights(qc, (l) => l.id === light.id, () => light),
  });
}

/** `mutate(ids)`: turns off every reachable light; `ids` are the ones to switch off right away in the UI. */
export function useAllLightsOff() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.allLightsOff(),
    onMutate: async (ids = []) => {
      await qc.cancelQueries({ queryKey: qk.lights });
      const prev = qc.getQueryData(qk.lights);
      patchLights(qc, (l) => ids.includes(l.id), (l) => ({ ...l, on: false }));
      return { prev };
    },
    onError: (_e, _v, ctx) => ctx?.prev && qc.setQueryData(qk.lights, ctx.prev),
    onSuccess: (lights) => Array.isArray(lights) && qc.setQueryData(qk.lights, lights),
  });
}

/** Blink a light so the user can tell which one a channel drives (Add device → Test). */
export function useIdentifyLight() {
  return useMutation({ mutationFn: (id) => api.identifyLight(id) });
}

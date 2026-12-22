import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/endpoints';
import { ApiError, ERR } from '../api/client';
import { connection } from '../lib/connection';
import { isSwitchBoard, withBoards } from '../lib/lights';
import { PRESS_STATUS, isFinalPress, onPressFinal, settlePress } from '../lib/lightPresses';
import { usePollInterval } from './useDevices';
import { qk } from './keys';

/**
 * Every light of the user: `[{id, device_id, button, name, room}]`. A light is one button of a switch board; the
 * board owns on/off, so there is no light state here. Pass `enabled: false` while the user has no switch board,
 * so the endpoint isn't asked for nothing.
 */
export function useLights({ enabled = true } = {}) {
  const refetchInterval = usePollInterval();
  return useQuery({ queryKey: qk.lights, queryFn: api.lights, refetchInterval, enabled });
}

/**
 * The user's switch boards among `devices`, and their lights joined with them (`withBoards`). Lights are only
 * fetched while there is a board. `query` is the lights query (pending, error, refetch).
 */
export function useBoardLights(devices) {
  const boards = (devices ?? []).filter(isSwitchBoard);
  const query = useLights({ enabled: boards.length > 0 });
  return { boards, lights: withBoards(query.data ?? [], boards), query };
}

/** Apply `fn(light) → light` to the lights matching `match`. */
export function patchLights(qc, match, fn) {
  qc.setQueryData(qk.lights, (list) => (Array.isArray(list) ? list.map((l) => (match(l) ? fn(l) : l)) : list));
}

/**
 * Rename or move a light: `mutate({id, name?, room?})`. Optimistic; on error only that light goes back, so a
 * failed rename doesn't undo another one made meanwhile.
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
    onSuccess: (light) => light && patchLights(qc, (l) => l.id === light.id, () => toStored(light)),
  });
}

/** Poll a queued press this often: fast while the socket is down, slowly as a safety net while it is up. */
export const PRESS_POLL_MS = { socketDown: 1000, socketUp: 5000 };
/** Give up waiting after this long (the backend's press job times out after 80 s). */
export const PRESS_TIMEOUT_MS = 90_000;

const noAnswer = (press) =>
  new ApiError({ message: "The switch didn't respond", status: 0, code: ERR.DEVICE_UNREACHABLE, data: press });

/**
 * Wait for a queued press to end: `.light.pressed` (via `settlePress`) or a poll of `fetchPress()`. Resolves to the
 * final press (`done` or `failed`); rejects when nothing is known after `PRESS_TIMEOUT_MS` or the press is gone.
 */
export function waitForPress(press, fetchPress) {
  if (isFinalPress(press)) return Promise.resolve(press);
  return new Promise((resolve, reject) => {
    const started = Date.now();
    let settled = false;
    let timer = null;
    let off = () => {};
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      off();
      fn(value);
    };
    const schedule = () => {
      if (settled) return;
      const ms = connection.get().socket === 'connected' ? PRESS_POLL_MS.socketUp : PRESS_POLL_MS.socketDown;
      timer = setTimeout(tick, ms);
    };
    const tick = async () => {
      if (Date.now() - started >= PRESS_TIMEOUT_MS) return finish(reject, noAnswer(press));
      try {
        const current = await fetchPress();
        if (isFinalPress(current)) return settlePress(current); // also tells other waiters of this press
      } catch (err) {
        if (err?.status === 404) return finish(reject, noAnswer(press)); // expired or unknown: nothing to wait for
        // Server blip: keep trying until the timeout.
      }
      schedule();
    };
    off = onPressFinal(press.id, (final) => finish(resolve, final));
    schedule();
  });
}

/** A `failed` press as an ApiError, so `describeSwitchError` and the toasts treat it like any device error. */
const pressError = (press) =>
  new ApiError({
    message: press.error?.message || "The switch didn't respond",
    status: 0,
    code: press.error?.code ?? ERR.DEVICE_UNREACHABLE,
    data: press,
  });

/**
 * Press a light's button on its board: `mutate(id)`. The backend queues the press (202) and the mutation stays
 * pending until the board has answered. Resolves to the final press `{id, light_id, status: 'done', on}` (`on` =
 * the board's answer, `null` when it didn't say); a `failed` press rejects with its `error.code`. The answer is a
 * snapshot, not state: it isn't written to the cache, since the wall switch can change it at any time.
 */
export function usePressLight() {
  return useMutation({
    mutationFn: async (id) => {
      const press = await api.pressLight(id);
      const final = await waitForPress(press, () => api.lightPress(id, press.id));
      if (final.status === PRESS_STATUS.FAILED) throw pressError(final);
      return final;
    },
  });
}

/** A light as kept in the cache: without a press answer. */
const toStored = ({ on: _on, ...light }) => light;

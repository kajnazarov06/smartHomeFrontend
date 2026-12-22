// Light presses are queued by the backend: `POST /lights/{id}/press` answers 202 with a press
// `{id, light_id, status, on, error, …}` and the result arrives later as `.light.pressed {press}` (or by polling
// `GET /lights/{id}/presses/{pressId}`). This store hands those results to whoever is waiting for them. A press
// result is a snapshot of the board, so it never goes into the query cache.

export const PRESS_STATUS = Object.freeze({ QUEUED: 'queued', RUNNING: 'running', DONE: 'done', FAILED: 'failed' });

export const isFinalPress = (press) => press?.status === PRESS_STATUS.DONE || press?.status === PRESS_STATUS.FAILED;

/** How long a result that nobody waits for (yet) is kept: the broadcast can beat the POST's own answer. */
const KEEP_MS = 60_000;

const finished = new Map(); // press id → final press
const waiters = new Map(); // press id → Set<fn(press)>

/** A press update (broadcast or poll). Only final presses settle anything. */
export function settlePress(press) {
  if (!press?.id || !isFinalPress(press)) return;
  const fns = waiters.get(press.id);
  if (fns) {
    waiters.delete(press.id);
    fns.forEach((fn) => fn(press));
    return;
  }
  finished.set(press.id, press);
  setTimeout(() => finished.delete(press.id), KEEP_MS);
}

/** Calls `fn(finalPress)` once the press with `id` is final (at once if it already is). Returns an unsubscribe. */
export function onPressFinal(id, fn) {
  const done = finished.get(id);
  if (done) {
    finished.delete(id);
    fn(done);
    return () => {};
  }
  if (!waiters.has(id)) waiters.set(id, new Set());
  waiters.get(id).add(fn);
  return () => {
    const fns = waiters.get(id);
    fns?.delete(fn);
    if (fns && !fns.size) waiters.delete(id);
  };
}

/** Test helper: forget every result and waiter. */
export function resetPresses() {
  finished.clear();
  waiters.clear();
}

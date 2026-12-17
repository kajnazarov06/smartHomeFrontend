import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/endpoints';
import { ERR } from '../api/client';
import { mergeRunUpdate, upsertRun } from '../lib/drivers';
import { usePollInterval } from './useDevices';
import { qk } from './keys';

/**
 * A device's hardware drivers → `{drivers, stale, query}`. `stale`: the device was offline, so they come from
 * the database. Live samples (`.driver.data`) and test progress (`.driver.test`) arrive through Echo.
 */
export function useDrivers(deviceId, { enabled = true } = {}) {
  const refetchInterval = usePollInterval();
  const query = useQuery({
    queryKey: qk.drivers(deviceId),
    queryFn: () => api.drivers(deviceId),
    enabled: !!deviceId && enabled,
    refetchInterval,
  });
  return { drivers: query.data?.data ?? [], stale: !!query.data?.meta?.stale, query };
}

/** Apply `fn(driver) → driver` to one driver of a device in the cache. */
export function patchDriver(qc, deviceId, driverId, fn) {
  qc.setQueryData(qk.drivers(deviceId), (prev) =>
    prev && Array.isArray(prev.data) ? { ...prev, data: prev.data.map((d) => (d.id === driverId ? fn(d) : d)) } : prev,
  );
}

/** Write a driver the API returned (whole or partial) into the cache. */
export function storeDriver(qc, deviceId, driver) {
  if (driver?.id) patchDriver(qc, deviceId, driver.id, (d) => ({ ...d, ...driver }));
}

/** A `.driver.data` push. */
export function applyDriverData(qc, { device_id, driver_id, online, running, sample, sample_at }) {
  patchDriver(qc, device_id, driver_id, (d) => ({
    ...d,
    online: online ?? d.online,
    running: running ?? d.running,
    sample: sample === undefined ? d.sample : sample,
    sample_at: sample_at ?? d.sample_at,
  }));
}

/** A `.driver.test` push: progress of a run, one device line (`event`) at a time. */
export function applyDriverTest(qc, { device_id, driver_id, run, event }) {
  qc.setQueryData(qk.driverRuns(device_id, driver_id), (list) => (list ? mergeRunUpdate(list, run, event) : list));
}

/** Seconds before `expires_in` runs out at which the watch is renewed. */
const RENEW_EARLY = 0.75;
const RETRY_MS = 15_000;

/**
 * Keeps the backend streaming a driver's data (`.driver.data`) while `enabled`: asks once, then again before
 * the watch expires. Stops for a driver without a stream; retries later after any other error.
 */
export function useDriverWatch(deviceId, driverId, enabled) {
  useEffect(() => {
    if (!enabled || !deviceId || !driverId) return undefined;
    let alive = true;
    let timer;
    const watch = () =>
      api
        .watchDriver(deviceId, driverId)
        .then((res) => {
          const secs = Number(res?.expires_in) || 60;
          if (alive) timer = setTimeout(watch, Math.max(5, secs * RENEW_EARLY) * 1000);
        })
        .catch((err) => {
          if (alive && err?.code !== ERR.DRIVER_STREAM_UNAVAILABLE) timer = setTimeout(watch, RETRY_MS);
        });
    watch();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [deviceId, driverId, enabled]);
}

/**
 * Save driver settings: `mutate({driverId, values})`, only keys of its `settings_schema`. Pushed live (503 when
 * the device is offline, 422 with field errors or `device_rejected`). A key the device settings share
 * (brightness) refreshes the device too.
 */
export function useUpdateDriverSettings(deviceId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ driverId, values }) => api.updateDriverSettings(deviceId, driverId, values),
    onSuccess: (driver, { values }) => {
      storeDriver(qc, deviceId, driver);
      const settings = qc.getQueryData(qk.device(deviceId))?.settings;
      if (settings && Object.keys(values ?? {}).some((k) => k in settings)) {
        qc.invalidateQueries({ queryKey: qk.device(deviceId) });
      }
    },
  });
}

/** Start or stop a driver: `mutate({driverId, running})`. Optimistic; 409 `device_conflict` when it can't be stopped. */
export function useSetDriverRunning(deviceId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ driverId, running }) => api.setDriverRunning(deviceId, driverId, running),
    onMutate: async ({ driverId, running }) => {
      await qc.cancelQueries({ queryKey: qk.drivers(deviceId) });
      const prev = qc.getQueryData(qk.drivers(deviceId))?.data?.find((d) => d.id === driverId);
      patchDriver(qc, deviceId, driverId, (d) => ({ ...d, running }));
      return { prev };
    },
    onError: (_e, { driverId }, ctx) => ctx?.prev && patchDriver(qc, deviceId, driverId, (d) => ({ ...d, running: ctx.prev.running })),
    onSuccess: (driver) => storeDriver(qc, deviceId, driver),
  });
}

/** The latest 20 test runs of a driver, newest first. Pushed progress is merged in by `applyDriverTest`. */
export function useDriverRuns(deviceId, driverId, { enabled = true } = {}) {
  return useQuery({
    queryKey: qk.driverRuns(deviceId, driverId),
    queryFn: () => api.driverRuns(deviceId, driverId),
    enabled: !!deviceId && !!driverId && enabled,
  });
}

/**
 * Run a test: `mutate({driverId, test, input})`. 202 → the queued run goes first in the list; its progress
 * arrives as `.driver.test`. 409 `driver_test_running` (one test per device), 422 field errors, 503 offline.
 */
export function useRunDriverTest(deviceId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ driverId, test, input }) => api.runDriverTest(deviceId, driverId, test, input),
    onSuccess: (run, { driverId }) => qc.setQueryData(qk.driverRuns(deviceId, driverId), (list) => upsertRun(list, run)),
  });
}

/** Stop the running test of a driver: `mutate({driverId})`. 409 `device_conflict` when nothing runs. */
export function useStopDriverTest(deviceId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ driverId }) => api.stopDriverTest(deviceId, driverId),
    onSuccess: (run, { driverId }) => {
      if (run) qc.setQueryData(qk.driverRuns(deviceId, driverId), (list) => upsertRun(list, run));
      else qc.invalidateQueries({ queryKey: qk.driverRuns(deviceId, driverId) });
    },
  });
}

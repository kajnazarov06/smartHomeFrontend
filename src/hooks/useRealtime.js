import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { getEcho } from '../lib/echo';
import { connection } from '../lib/connection';
import { forgetDevice, patchDeviceCache } from './useDevices';
import { patchLights } from './useLights';
import { applyDriverData, applyDriverTest } from './useDrivers';
import { settlePress } from '../lib/lightPresses';
import { qk } from './keys';

/**
 * Subscribes to `private-users.{id}` and writes pushed values straight into the
 * TanStack Query cache, so cards and detail update without refetching.
 *
 * `onAccessLost(device)` runs when the owner takes a device away from this member, before it leaves the cache.
 */
export function useRealtime(userId, { onAlarmRinging, onAccessLost } = {}) {
  const qc = useQueryClient();
  const ringRef = useRef(onAlarmRinging);
  ringRef.current = onAlarmRinging;
  const lostRef = useRef(onAccessLost);
  lostRef.current = onAccessLost;

  useEffect(() => {
    if (!userId) return undefined;
    const echo = getEcho();
    if (!echo) {
      connection.reportSocket('unavailable');
      return undefined;
    }
    const name = `users.${userId}`;
    const channel = echo.private(name);

    channel
      .listen('.device.state', ({ device_id, state }) => {
        patchDeviceCache(qc, device_id, (d) => ({
          ...d,
          state: { ...(d.state ?? {}), ...state },
          next_alarm: state?.next_alarm ?? d.next_alarm,
          online: true,
          last_seen_at: new Date().toISOString(),
        }));
      })
      .listen('.device.status', ({ device_id, online, last_seen_at }) => {
        patchDeviceCache(qc, device_id, (d) => ({ ...d, online, last_seen_at: last_seen_at ?? d.last_seen_at }));
        // Alarms come back from cache (stale) while offline; refresh when the clock returns.
        if (online) qc.invalidateQueries({ queryKey: qk.alarms(device_id) });
      })
      .listen('.discovery.finished', ({ devices }) => {
        qc.setQueryData(qk.discovery, (prev) => ({
          ...(prev ?? {}),
          data: devices ?? [],
          scanned_at: new Date().toISOString(),
          finishedAt: Date.now(),
        }));
      })
      .listen('.light.updated', ({ light }) => {
        if (light?.id) patchLights(qc, (l) => l.id === light.id, (l) => ({ ...l, ...light }));
      })
      .listen('.driver.data', (payload) => applyDriverData(qc, payload))
      .listen('.driver.test', (payload) => applyDriverTest(qc, payload))
      .listen('.drivers.updated', ({ device_id }) => qc.invalidateQueries({ queryKey: qk.drivers(device_id) }))
      .listen('.light.pressed', ({ press }) => settlePress(press))
      .listen('.device.permissions', ({ device_id, permissions }) => {
        const known = qc.getQueryData(qk.devices)?.find((d) => d.id === device_id);
        if (!permissions?.length) {
          lostRef.current?.(known ?? { id: device_id });
          forgetDevice(qc, device_id);
        } else if (known) {
          patchDeviceCache(qc, device_id, (d) => ({ ...d, permissions }));
        } else {
          // Newly shared: the list doesn't have it yet, so fetch it (and its lights).
          qc.invalidateQueries({ queryKey: qk.devices });
          qc.invalidateQueries({ queryKey: qk.lights });
        }
      })
      .listen('.alarm.ringing', (payload) => ringRef.current?.(payload));

    return () => echo.leave(name);
  }, [userId, qc]);
}

import { ApiError } from '../api/client';
import { CAP, DEVICE_TYPE } from '../lib/deviceTypes';

export function makeDevice(overrides = {}) {
  return {
    id: 'clk-1',
    name: 'Bedroom',
    type: DEVICE_TYPE.CLOCK,
    type_label: 'Bedroom clock',
    capabilities: [CAP.CLOCK, CAP.ALARM, CAP.TEMPERATURE, CAP.HUMIDITY],
    online: true,
    last_seen_at: new Date().toISOString(),
    last_ip: '192.168.1.57',
    fw_version: '1.2.0',
    next_alarm: '07:00',
    state: { tz: 'Europe/Berlin', temperature_c: 21.46, humidity_pct: 44.6, wifi_rssi: -60 },
    settings: { tz: 'Europe/Berlin', brightness: 70, snooze_min: 10 },
    ...overrides,
  };
}

export function makeAlarm(overrides = {}) {
  return { id: 1, time: '07:00', days: [1, 2, 3, 4, 5], label: null, enabled: true, snooze_min: 10, ...overrides };
}

/** Shape of GET /api/devices/{id}/alarms. */
export const alarmsResponse = (alarms, meta = {}) => ({ data: alarms, meta });

export const unreachableError = () =>
  new ApiError({ message: 'Device unreachable', status: 503, code: 'device_unreachable' });

export const validationError = (errors, data = {}) =>
  new ApiError({ message: 'The given data was invalid.', status: 422, errors, data: { errors, ...data } });

/** A switch board (device with the `switch` capability). */
export function makeBoard(overrides = {}) {
  return makeDevice({
    id: 'SW-1',
    name: 'Living room board',
    type: DEVICE_TYPE.SWITCH,
    type_label: 'Smart switch',
    capabilities: [CAP.SWITCH],
    channels: 2,
    next_alarm: null,
    state: { wifi_rssi: -50 },
    settings: {},
    ...overrides,
  });
}

/** A light (one channel of a switch board). */
export function makeLight(overrides = {}) {
  return { id: 'SW-1-1', device_id: 'SW-1', channel: 1, name: 'Main room light', room: 'Living room', on: false, ...overrides };
}

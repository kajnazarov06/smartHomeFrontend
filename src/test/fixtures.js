import { ApiError } from '../api/client';
import { CAP, DEVICE_TYPE } from '../lib/deviceTypes';
import { ROLE } from '../lib/permissions';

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
    next_alarm: null,
    state: { wifi_rssi: -50 },
    settings: {},
    ...overrides,
  });
}

/** A light (one button of a switch board; no on/off state). */
export function makeLight(overrides = {}) {
  return { id: 'SW-1-1', device_id: 'SW-1', button: 1, name: 'Main room light', room: 'Living room', ...overrides };
}

/** A queued light press as `POST /lights/{id}/press` answers it (202); pass `status: 'done'`/`'failed'` for a result. */
export function makePress(overrides = {}) {
  return {
    id: 'p-1',
    light_id: 'SW-1-1',
    device_id: 'SW-1',
    button: 1,
    status: 'queued',
    attempts: 0,
    on: null,
    error: null,
    queued_at: '2026-12-22T10:00:00+00:00',
    finished_at: null,
    ...overrides,
  };
}

/** The signed-in owner (sees everything, owner-only screens included). */
export function makeOwner(overrides = {}) {
  return { id: 1, username: 'alex', email: 'alex@example.com', role: ROLE.OWNER, ...overrides };
}

/** A signed-in member: sees only devices shared with them, per `device.permissions`. */
export function makeMember(overrides = {}) {
  return { id: 2, username: 'linh', email: null, role: ROLE.MEMBER, ...overrides };
}

/** A member as GET /api/members lists them. */
export function makeMemberRow(overrides = {}) {
  return { ...makeMember(), created_at: '2026-12-02T10:00:00Z', devices: [], ...overrides };
}

/** A hardware driver as GET /api/devices/{id}/drivers lists it (the fake clock's DHT11). */
export function makeDriver(overrides = {}) {
  return {
    id: 'dht11',
    device_id: 'clk-1',
    name: 'Room climate sensor',
    kind: 'sensor',
    model: 'DHT11',
    bus: 'single-wire GPIO',
    description: 'Temperature and humidity. Stopped: readings are null.',
    pins: { data: 4 },
    online: true,
    running: true,
    stoppable: true,
    data_fields: [
      { key: 'temperature_c', type: 'number', unit: '°C', description: 'Calibrated temperature' },
      { key: 'humidity_pct', type: 'number', unit: '%', description: 'Calibrated humidity' },
      { key: 'valid', type: 'bool', unit: null, description: 'False when the sensor did not answer' },
    ],
    sample: { temperature_c: 22.4, humidity_pct: 41, valid: true },
    sample_at: new Date().toISOString(),
    settings: { temperature_offset_c: 0, humidity_offset_pct: 0 },
    settings_schema: [
      { key: 'temperature_offset_c', type: 'number', unit: '°C', min: -10, max: 10, default: 0, description: 'Added to every temperature reading' },
      { key: 'humidity_offset_pct', type: 'number', unit: '%', min: -20, max: 20, default: 0, description: 'Added to every humidity reading' },
    ],
    tests: [
      {
        id: 'read',
        description: 'Reads the sensor several times',
        stoppable: true,
        inputs: [{ key: 'count', type: 'int', unit: null, min: 1, max: 30, default: 5, description: 'Number of readings' }],
      },
    ],
    stream: { interval_ms: 2000 },
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

/** The always-on RTC driver (can't be stopped). */
export function makeRtcDriver(overrides = {}) {
  return makeDriver({
    id: 'rtc',
    name: 'Real-time clock',
    kind: 'clock',
    model: 'DS3231',
    bus: 'I2C (0x68)',
    description: "Keeps the time without Wi-Fi. Can't be stopped.",
    stoppable: false,
    data_fields: [{ key: 'time', type: 'string', unit: null, description: 'Local time' }],
    sample: { time: '2026-12-12T10:15:02', ntp_synced: true },
    settings: { ntp_sync: true },
    settings_schema: [{ key: 'ntp_sync', type: 'bool', unit: null, default: true, description: 'Sync from NTP every 6 h' }],
    tests: [{ id: 'ntp_sync', description: 'Syncs from NTP now', stoppable: false, inputs: [] }],
    ...overrides,
  });
}

/** A test run as GET …/tests lists it. */
export function makeRun(overrides = {}) {
  return {
    id: 12,
    test: 'read',
    input: { count: 2 },
    status: 'passed',
    message: null,
    elapsed_ms: 2010,
    events: [
      { event: 'start', driver: 'dht11', test: 'read', input: { count: 2 }, stoppable: true },
      { event: 'log', level: 'info', elapsed_ms: 3, message: 'reading 1/2: 22.4 °C, 41 %' },
      { event: 'end', result: 'passed', elapsed_ms: 2010, message: null },
    ],
    user_id: 1,
    created_at: '2026-12-12T10:20:00+00:00',
    started_at: '2026-12-12T10:20:00+00:00',
    finished_at: '2026-12-12T10:20:02+00:00',
    ...overrides,
  };
}

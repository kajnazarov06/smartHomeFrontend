// Hardware drivers: everything is drawn from the manifest the device reports (data_fields, settings_schema,
// tests[].inputs). Manifests carry keys, types and units but no labels, so labels come from the keys.

import { pad2 } from './format';

/** `type` of a data field, setting or test input. */
export const FIELD_TYPE = Object.freeze({
  INT: 'int',
  NUMBER: 'number',
  BOOL: 'bool',
  STRING: 'string',
  LIST: 'list',
});

/** `status` of a test run. */
export const RUN_STATUS = Object.freeze({
  QUEUED: 'queued',
  RUNNING: 'running',
  PASSED: 'passed',
  FAILED: 'failed',
  STOPPED: 'stopped',
  ERROR: 'error',
});

export const isActiveRun = (run) => run?.status === RUN_STATUS.QUEUED || run?.status === RUN_STATUS.RUNNING;

const AGO = '_s_ago';
const UNIT_SUFFIX = /_(c|f|pct|hz|ms|s|v|mv|ma|db|dbm|lux)$/;
const WORDS = { ntp: 'NTP', lcd: 'LCD', rtc: 'RTC', eq: 'EQ', id: 'ID', ip: 'IP', i2c: 'I²C', mp3: 'MP3', sd: 'SD', utc: 'UTC', rssi: 'RSSI', wifi: 'Wi-Fi', tz: 'time zone' };

/** "temperature_offset_c" → "Temperature offset", "ntp_sync" → "NTP sync", "last_sync_s_ago" → "Last sync". */
export function keyLabel(key) {
  let k = String(key ?? '');
  if (k.endsWith(AGO)) k = k.slice(0, -AGO.length);
  const text = k
    .replace(UNIT_SUFFIX, '')
    .split('_')
    .filter(Boolean)
    .map((w) => WORDS[w] ?? w)
    .join(' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "read" → "Read", "ntp_sync" → "NTP sync". */
export const testLabel = keyLabel;

function typeOf(value) {
  if (typeof value === 'boolean') return FIELD_TYPE.BOOL;
  if (typeof value === 'number') return Number.isInteger(value) ? FIELD_TYPE.INT : FIELD_TYPE.NUMBER;
  if (Array.isArray(value)) return FIELD_TYPE.LIST;
  return FIELD_TYPE.STRING;
}

function secondsAgo(s) {
  if (s < 60) return `${s} s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60} min ago` : `${h} h ago`;
}

const withUnit = (v, unit) => (unit ? `${v} ${unit}` : String(v));

/**
 * One value of a sample as text. `null` stays `null` (a stopped or failed read): the caller shows it greyed.
 * Lists are joined with new lines (an LCD's rows).
 */
export function formatSampleValue(field, value) {
  if (value === null || value === undefined) return null;
  const type = field?.type ?? typeOf(value);
  if (String(field?.key ?? '').endsWith(AGO) && typeof value === 'number') return secondsAgo(Math.round(value));
  if (type === FIELD_TYPE.BOOL || typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) return value.map((v) => (v === null ? '' : String(v))).join('\n');
  if (typeof value === 'number') {
    const n = type === FIELD_TYPE.INT || Number.isInteger(value) ? value : Math.round(value * 10) / 10;
    return withUnit(n, field?.unit);
  }
  if (typeof value === 'object') return JSON.stringify(value);
  return withUnit(value, field?.unit);
}

/**
 * The tiles of a driver's Data tab: every `data_fields` entry first, then keys the sample carries beyond them
 * (their type is guessed from the value). `{key, label, text, description, mono, tone}`; tone is
 * `null` (greyed null), `ok`/`warn` (a `valid` flag) or `err` (a `last_error`).
 */
export function sampleTiles(driver) {
  const sample = driver?.sample ?? {};
  const fields = Array.isArray(driver?.data_fields) ? driver.data_fields : [];
  const known = new Set(fields.map((f) => f.key));
  const extras = Object.keys(sample)
    .filter((k) => !known.has(k))
    .map((key) => ({ key, type: typeOf(sample[key]), unit: null }));
  return [...fields, ...extras].map((f) => {
    const value = sample[f.key];
    const text = formatSampleValue(f, value);
    let tone;
    if (text === null) tone = 'null';
    else if (f.key === 'valid') tone = value ? 'ok' : 'warn';
    else if (f.key === 'last_error') tone = 'err';
    return {
      key: f.key,
      label: keyLabel(f.key),
      text: text ?? 'null',
      description: f.description ?? undefined,
      mono: f.type === FIELD_TYPE.LIST || Array.isArray(value),
      tone,
    };
  });
}

/** The control a setting or test input gets: `range` (number with bounds), `number`, `toggle` or `text`. */
export function controlFor(field) {
  const numeric = field?.type === FIELD_TYPE.INT || field?.type === FIELD_TYPE.NUMBER;
  if (numeric) return Number.isFinite(field.min) && Number.isFinite(field.max) ? 'range' : 'number';
  if (field?.type === FIELD_TYPE.BOOL) return 'toggle';
  return 'text';
}

/** Slider step: 1 for ints, a fraction of the span for decimals. */
export function stepFor(field) {
  if (field?.type !== FIELD_TYPE.NUMBER) return 1;
  const span = Number(field.max) - Number(field.min);
  if (!(span > 0)) return 0.1;
  if (span <= 5) return 0.1;
  if (span <= 50) return 0.5;
  return 1;
}

/** A form value (string from an input, number from a slider, boolean from a switch) in the field's type. */
export function castValue(field, value) {
  if (field?.type === FIELD_TYPE.BOOL) return !!value;
  if (field?.type === FIELD_TYPE.INT || field?.type === FIELD_TYPE.NUMBER) {
    if (value === '' || value === null || value === undefined) return undefined;
    const n = Number(value);
    return Number.isFinite(n) ? n : value;
  }
  return value ?? '';
}

/** "+1.5 °C" for a signed setting (its range goes below 0), "20" for volume. */
export function formatSetting(field, value) {
  if (typeof value !== 'number') return String(value ?? '');
  const signed = Number(field?.min) < 0 && value > 0 ? `+${value}` : String(value);
  return withUnit(signed, field?.unit);
}

/** The keys of `values` that differ from `settings`, cast to their types: the body of PUT …/settings. */
export function changedSettings(schema = [], settings = {}, values = {}) {
  const out = {};
  for (const f of schema) {
    if (!(f.key in values)) continue;
    const v = castValue(f, values[f.key]);
    if (v !== undefined && v !== settings?.[f.key]) out[f.key] = v;
  }
  return out;
}

/** A test's inputs from its form: empty fields are left out so the device uses its default. */
export function testInput(test, values = {}) {
  const out = {};
  for (const f of test?.inputs ?? []) {
    const v = castValue(f, values[f.key]);
    if (v !== undefined && v !== '') out[f.key] = v;
  }
  return out;
}

/** "read(count=3)": the call line at the top of a run's log. */
export function describeCall(run) {
  const args = Object.entries(run?.input ?? {})
    .map(([k, v]) => `${k}=${typeof v === 'string' ? JSON.stringify(v) : v}`)
    .join(', ');
  return `${run?.test ?? 'test'}(${args})`;
}

/** "14:52:31" in the browser's zone for an event `elapsed_ms` after `started_at`. */
export function logTime(startedAt, elapsedMs = 0) {
  const base = startedAt ? new Date(startedAt).getTime() : NaN;
  if (!Number.isFinite(base)) return '';
  const d = new Date(base + (Number(elapsedMs) || 0));
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

const seconds = (ms) => `${(Number(ms) / 1000).toFixed(1)} s`;

/** A run's events as log lines `{key, time, text, tone}` (tone: muted | ok | warn | err | text). */
export function runLog(run) {
  if (!run) return [];
  const events = Array.isArray(run.events) ? run.events : [];
  const lines = events.map((e, i) => {
    const time = logTime(run.started_at ?? run.created_at, e.elapsed_ms);
    const key = `${run.id}-${i}`;
    if (e.event === 'start') return { key, time, text: `→ ${describeCall({ test: e.test ?? run.test, input: e.input ?? run.input })}`, tone: 'muted' };
    if (e.event === 'end') {
      if (e.result === RUN_STATUS.PASSED) return { key, time, text: `✓ Passed · ${seconds(e.elapsed_ms)}`, tone: 'ok' };
      if (e.result === RUN_STATUS.STOPPED) return { key, time, text: '■ Stopped', tone: 'warn' };
      return { key, time, text: `✕ Failed${e.message ? `: ${e.message}` : ''}`, tone: 'err' };
    }
    const tone = e.level === 'error' ? 'err' : e.level === 'warn' || e.level === 'warning' ? 'warn' : 'text';
    return { key, time, text: String(e.message ?? ''), tone };
  });
  if (!events.length) {
    lines.push({ key: `${run.id}-call`, time: '', text: `→ ${describeCall(run)}`, tone: 'muted' });
  }
  const ended = events.some((e) => e.event === 'end');
  if (!ended && run.status === RUN_STATUS.QUEUED) lines.push({ key: `${run.id}-wait`, time: '', text: 'Waiting for the device…', tone: 'muted' });
  if (!ended && run.status === RUN_STATUS.ERROR) {
    lines.push({ key: `${run.id}-err`, time: '', text: `✕ ${run.message || "The test couldn't be completed"}`, tone: 'err' });
  }
  if (!ended && run.status === RUN_STATUS.STOPPED) lines.push({ key: `${run.id}-stop`, time: '', text: '■ Stopped', tone: 'warn' });
  return lines;
}

/**
 * Apply a `.driver.test` push (`{run, event}`) to a run list: merge the run's fields into the one with its id
 * (or put it first when it's new) and append `event` to its log.
 */
export function mergeRunUpdate(list, run, event) {
  if (!run?.id) return list;
  const runs = Array.isArray(list) ? list : [];
  const found = runs.find((r) => r.id === run.id);
  const merge = (r) => ({
    ...r,
    ...run,
    events: event ? [...(Array.isArray(r.events) ? r.events : []), event] : r.events,
  });
  if (found) return runs.map((r) => (r.id === run.id ? merge(r) : r));
  return [merge({ events: [] }), ...runs];
}

/** Put a run the API returned into a run list (replacing the one with its id, newest first). */
export function upsertRun(list, run) {
  if (!run?.id) return list;
  const runs = Array.isArray(list) ? list : [];
  return runs.some((r) => r.id === run.id)
    ? runs.map((r) => (r.id === run.id ? { ...r, ...run, events: run.events ?? r.events } : r))
    : [run, ...runs];
}

/** The newest finished run of each test: `{testId: run}`. */
export function lastResults(runs = []) {
  const out = {};
  for (const r of runs) if (!isActiveRun(r) && !out[r.test]) out[r.test] = r;
  return out;
}

/** The driver whose settings contain `key` (the device-wide brightness is also the display driver's). */
export const driverWithSetting = (drivers = [], key) =>
  drivers.find((d) => Array.isArray(d.settings_schema) && d.settings_schema.some((f) => f.key === key));

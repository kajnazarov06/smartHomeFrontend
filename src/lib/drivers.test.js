import { describe, expect, it } from 'vitest';
import { makeDriver, makeRun } from '../test/fixtures';
import {
  changedSettings,
  controlFor,
  formatSampleValue,
  formatSetting,
  keyLabel,
  lastResults,
  mergeRunUpdate,
  runLog,
  sampleTiles,
  stepFor,
  testInput,
  upsertRun,
} from './drivers';

describe('keyLabel', () => {
  it('drops unit suffixes and spells acronyms', () => {
    expect(keyLabel('temperature_offset_c')).toBe('Temperature offset');
    expect(keyLabel('humidity_pct')).toBe('Humidity');
    expect(keyLabel('long_press_ms')).toBe('Long press');
    expect(keyLabel('ntp_sync')).toBe('NTP sync');
    expect(keyLabel('last_sync_s_ago')).toBe('Last sync');
    expect(keyLabel('read')).toBe('Read');
  });
});

describe('formatSampleValue', () => {
  it('formats by type and unit', () => {
    expect(formatSampleValue({ type: 'number', unit: '°C' }, 22.44)).toBe('22.4 °C');
    expect(formatSampleValue({ type: 'int', unit: '%' }, 41)).toBe('41 %');
    expect(formatSampleValue({ type: 'bool' }, false)).toBe('No');
    expect(formatSampleValue({ type: 'list' }, ['12:00', 'T:22'])).toBe('12:00\nT:22');
    expect(formatSampleValue({ key: 'last_beep_s_ago', type: 'int', unit: 's' }, 125)).toBe('2 min ago');
  });

  it('keeps null as null (a stopped or failed read)', () => {
    expect(formatSampleValue({ type: 'number' }, null)).toBeNull();
  });
});

describe('sampleTiles', () => {
  it('lists data fields first, then extra sample keys, with tones', () => {
    const tiles = sampleTiles(makeDriver({ sample: { temperature_c: null, humidity_pct: 41, valid: false, last_error: 'no card' } }));
    expect(tiles.map((t) => t.label)).toEqual(['Temperature', 'Humidity', 'Valid', 'Last error']);
    expect(tiles[0]).toMatchObject({ text: 'null', tone: 'null' });
    expect(tiles[2]).toMatchObject({ text: 'No', tone: 'warn' });
    expect(tiles[3]).toMatchObject({ text: 'no card', tone: 'err' });
  });

  it('has no tiles without a sample or fields', () => {
    expect(sampleTiles(makeDriver({ data_fields: [], sample: null }))).toEqual([]);
  });
});

describe('settings helpers', () => {
  const schema = makeDriver().settings_schema;

  it('picks a control and a step from the field', () => {
    expect(controlFor(schema[0])).toBe('range');
    expect(controlFor({ type: 'int' })).toBe('number');
    expect(controlFor({ type: 'bool' })).toBe('toggle');
    expect(controlFor({ type: 'string' })).toBe('text');
    expect(stepFor(schema[0])).toBe(0.5);
    expect(stepFor({ type: 'int', min: 0, max: 100 })).toBe(1);
  });

  it('signs a setting whose range goes below zero', () => {
    expect(formatSetting(schema[0], 1.5)).toBe('+1.5 °C');
    expect(formatSetting({ min: 0, unit: null }, 20)).toBe('20');
  });

  it('sends only changed keys, cast to their types', () => {
    const current = { temperature_offset_c: 0, humidity_offset_pct: 0 };
    expect(changedSettings(schema, current, { temperature_offset_c: -1.5, humidity_offset_pct: 0 })).toEqual({ temperature_offset_c: -1.5 });
    expect(changedSettings(schema, current, { temperature_offset_c: '2' })).toEqual({ temperature_offset_c: 2 });
    expect(changedSettings(schema, current, current)).toEqual({});
  });

  it('leaves empty test inputs out so the device uses its default', () => {
    const test = { inputs: [{ key: 'count', type: 'int' }, { key: 'text', type: 'string' }] };
    expect(testInput(test, { count: '3', text: '' })).toEqual({ count: 3 });
    expect(testInput(test, { count: '' })).toEqual({});
  });
});

describe('runs', () => {
  it('turns events into log lines', () => {
    const lines = runLog(makeRun());
    expect(lines.map((l) => l.text)).toEqual(['→ read(count=2)', 'reading 1/2: 22.4 °C, 41 %', '✓ Passed · 2.0 s']);
    expect(lines.map((l) => l.tone)).toEqual(['muted', 'text', 'ok']);
  });

  it('describes a queued run and one that could not be completed', () => {
    expect(runLog(makeRun({ status: 'queued', events: null })).map((l) => l.text)).toEqual(['→ read(count=2)', 'Waiting for the device…']);
    expect(runLog(makeRun({ status: 'error', message: 'Device timed out', events: [] })).at(-1)).toMatchObject({ text: '✕ Device timed out', tone: 'err' });
  });

  it('merges a pushed update into its run and appends the event', () => {
    const list = [makeRun({ id: 13, status: 'queued', events: null }), makeRun()];
    const event = { event: 'log', level: 'info', elapsed_ms: 5, message: 'hi' };
    const next = mergeRunUpdate(list, { id: 13, status: 'running' }, event);
    expect(next[0]).toMatchObject({ id: 13, status: 'running', events: [event] });
    expect(next[1]).toBe(list[1]);
  });

  it('puts an unknown pushed run first', () => {
    const next = mergeRunUpdate([makeRun()], { id: 14, test: 'read', status: 'queued' }, null);
    expect(next.map((r) => r.id)).toEqual([14, 12]);
  });

  it('upserts a run returned by the API and finds the last result per test', () => {
    const list = upsertRun([makeRun()], makeRun({ id: 13, status: 'failed' }));
    expect(list.map((r) => r.id)).toEqual([13, 12]);
    expect(lastResults([makeRun({ id: 14, status: 'running' }), ...list]).read.id).toBe(13);
  });
});

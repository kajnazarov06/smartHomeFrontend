import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { getEcho } from '../lib/echo';
import { connection } from '../lib/connection';
import { createTestQueryClient, queryWrapper } from '../test/utils';
import { makeBoard, makeDevice, makeDriver, makeLight, makePress, makeRun } from '../test/fixtures';
import { onPressFinal } from '../lib/lightPresses';
import { useRealtime } from './useRealtime';

vi.mock('../lib/echo');

function fakeEcho() {
  const handlers = {};
  const channel = {
    listen: vi.fn((event, fn) => {
      handlers[event] = fn;
      return channel;
    }),
  };
  const echo = { private: vi.fn(() => channel), leave: vi.fn() };
  getEcho.mockReturnValue(echo);
  return { echo, handlers };
}

function setup(options) {
  const qc = createTestQueryClient();
  qc.setQueryData(['devices'], [makeDevice()]);
  qc.setQueryData(['device', 'clk-1'], makeDevice());
  qc.setQueryData(['alarms', 'clk-1'], { data: [] });
  const fake = fakeEcho();
  const hook = renderHook(() => useRealtime(7, options), { wrapper: queryWrapper(qc) });
  return { qc, ...fake, ...hook };
}

describe('useRealtime', () => {
  it('subscribes to the user channel and leaves it on unmount', () => {
    const { echo, unmount } = setup();
    expect(echo.private).toHaveBeenCalledWith('users.7');
    unmount();
    expect(echo.leave).toHaveBeenCalledWith('users.7');
  });

  it('does nothing without a user', () => {
    const { echo } = fakeEcho();
    renderHook(() => useRealtime(null), { wrapper: queryWrapper(createTestQueryClient()) });
    expect(echo.private).not.toHaveBeenCalled();
  });

  it('reports the socket unavailable when Echo cannot start', () => {
    getEcho.mockReturnValue(null);
    renderHook(() => useRealtime(7), { wrapper: queryWrapper(createTestQueryClient()) });
    expect(connection.get().socket).toBe('unavailable');
  });

  it('.device.state merges state into list and detail and marks the device online', () => {
    const { qc, handlers } = setup();
    qc.setQueryData(['device', 'clk-1'], makeDevice({ online: false }));

    act(() => handlers['.device.state']({ device_id: 'clk-1', state: { temperature_c: 23, next_alarm: '06:00' } }));

    const detail = qc.getQueryData(['device', 'clk-1']);
    expect(detail.state.temperature_c).toBe(23);
    expect(detail.state.humidity_pct).toBe(44.6);
    expect(detail.next_alarm).toBe('06:00');
    expect(detail.online).toBe(true);
    expect(qc.getQueryData(['devices'])[0].state.temperature_c).toBe(23);
  });

  it('.device.status updates online and refreshes alarms when the clock is back', () => {
    const { qc, handlers } = setup();

    act(() => handlers['.device.status']({ device_id: 'clk-1', online: false, last_seen_at: '2026-01-01T00:00:00Z' }));
    expect(qc.getQueryData(['device', 'clk-1'])).toMatchObject({ online: false, last_seen_at: '2026-01-01T00:00:00Z' });
    expect(qc.getQueryState(['alarms', 'clk-1']).isInvalidated).toBe(false);

    act(() => handlers['.device.status']({ device_id: 'clk-1', online: true }));
    expect(qc.getQueryData(['devices'])[0].online).toBe(true);
    expect(qc.getQueryData(['devices'])[0].last_seen_at).toBe('2026-01-01T00:00:00Z');
    expect(qc.getQueryState(['alarms', 'clk-1']).isInvalidated).toBe(true);
  });

  it('.discovery.finished stores the scan result', () => {
    const { qc, handlers } = setup();
    act(() => handlers['.discovery.finished']({ devices: [{ id: 'a1', host: '10.0.0.2' }] }));
    const discovery = qc.getQueryData(['discovery']);
    expect(discovery.data).toEqual([{ id: 'a1', host: '10.0.0.2' }]);
    expect(discovery.finishedAt).toEqual(expect.any(Number));
  });

  it('.alarm.ringing calls the latest callback', () => {
    const onAlarmRinging = vi.fn();
    const { handlers } = setup({ onAlarmRinging });
    handlers['.alarm.ringing']({ device_id: 'clk-1' });
    expect(onAlarmRinging).toHaveBeenCalledWith({ device_id: 'clk-1' });
  });

  it('.device.permissions updates the device permissions in list and detail', () => {
    const { qc, handlers } = setup();
    act(() => handlers['.device.permissions']({ device_id: 'clk-1', permissions: ['view', 'alarms'] }));
    expect(qc.getQueryData(['devices'])[0].permissions).toEqual(['view', 'alarms']);
    expect(qc.getQueryData(['device', 'clk-1']).permissions).toEqual(['view', 'alarms']);
  });

  it('.light.updated patches the renamed light only', () => {
    const { qc, handlers } = setup();
    qc.setQueryData(['lights'], [makeLight(), makeLight({ id: 'x', name: 'Other' })]);
    act(() => handlers['.light.updated']({ light: makeLight({ name: 'Desk lamp', room: 'Bedroom' }) }));
    expect(qc.getQueryData(['lights']).map((l) => [l.name, l.room])).toEqual([
      ['Desk lamp', 'Bedroom'],
      ['Other', 'Living room'],
    ]);
  });

  it('.light.pressed hands the result to the press waiting for it, not to the cache', () => {
    const { qc, handlers } = setup();
    qc.setQueryData(['lights'], [makeLight()]);
    const got = vi.fn();
    onPressFinal('p-1', got);
    act(() => handlers['.light.pressed']({ press: makePress({ status: 'done', on: true }) }));
    expect(got).toHaveBeenCalledWith(expect.objectContaining({ id: 'p-1', on: true }));
    expect(qc.getQueryData(['lights'])).toEqual([makeLight()]);
  });

  it('.device.permissions with [] drops the device and its lights, after telling onAccessLost', () => {
    const onAccessLost = vi.fn();
    const { qc, handlers } = setup({ onAccessLost });
    qc.setQueryData(['devices'], [makeDevice(), makeBoard()]);
    qc.setQueryData(['lights'], [makeLight(), makeLight({ id: 'x', device_id: 'SW-9' })]);

    act(() => handlers['.device.permissions']({ device_id: 'SW-1', permissions: [] }));
    expect(onAccessLost).toHaveBeenCalledWith(expect.objectContaining({ id: 'SW-1', name: 'Living room board' }));
    expect(qc.getQueryData(['devices']).map((d) => d.id)).toEqual(['clk-1']);
    expect(qc.getQueryData(['lights']).map((l) => l.id)).toEqual(['x']);

    act(() => handlers['.device.permissions']({ device_id: 'clk-1', permissions: [] }));
    expect(qc.getQueryData(['device', 'clk-1'])).toBeUndefined();
    expect(qc.getQueryData(['alarms', 'clk-1'])).toBeUndefined();
  });

  it('.device.permissions for a device not in the list refetches the list', () => {
    const { qc, handlers } = setup();
    act(() => handlers['.device.permissions']({ device_id: 'new-1', permissions: ['view'] }));
    expect(qc.getQueryState(['devices']).isInvalidated).toBe(true);
  });

  it('writes pushed driver samples into the drivers cache', () => {
    const { qc, handlers } = setup();
    qc.setQueryData(['drivers', 'clk-1'], { data: [makeDriver()], meta: { stale: false } });
    act(() =>
      handlers['.driver.data']({
        device_id: 'clk-1',
        driver_id: 'dht11',
        online: true,
        running: true,
        sample: { temperature_c: 23.1, humidity_pct: 40, valid: true },
        sample_at: '2026-12-12T10:15:04+00:00',
      }),
    );
    const driver = qc.getQueryData(['drivers', 'clk-1']).data[0];
    expect(driver.sample.temperature_c).toBe(23.1);
    expect(driver.sample_at).toBe('2026-12-12T10:15:04+00:00');
  });

  it('appends pushed test progress to its run', () => {
    const { qc, handlers } = setup();
    qc.setQueryData(['driver-runs', 'clk-1', 'dht11'], [makeRun({ id: 13, status: 'queued', events: null })]);
    const event = { event: 'log', level: 'info', elapsed_ms: 2005, message: 'reading 2/3' };
    act(() => handlers['.driver.test']({ device_id: 'clk-1', driver_id: 'dht11', run: { id: 13, status: 'running' }, event }));
    expect(qc.getQueryData(['driver-runs', 'clk-1', 'dht11'])[0]).toMatchObject({ status: 'running', events: [event] });
  });

  it('refetches the drivers when the backend says they changed', () => {
    const { qc, handlers } = setup();
    qc.setQueryData(['drivers', 'clk-1'], { data: [], meta: {} });
    act(() => {
      handlers['.drivers.updated']({ device_id: 'clk-1' });
    });
    expect(qc.getQueryState(['drivers', 'clk-1']).isInvalidated).toBe(true);
  });
});

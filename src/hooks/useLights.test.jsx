import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { api } from '../api/endpoints';
import { createTestQueryClient, deferred, queryWrapper } from '../test/utils';
import { ApiError } from '../api/client';
import { connection } from '../lib/connection';
import { resetPresses, settlePress } from '../lib/lightPresses';
import { makeBoard, makeDevice, makeLight, makePress, unreachableError } from '../test/fixtures';
import { qk } from './keys';
import { PRESS_POLL_MS, PRESS_TIMEOUT_MS, useBoardLights, usePressLight, useUpdateLight } from './useLights';

vi.mock('../api/endpoints');

function seeded() {
  const qc = createTestQueryClient();
  qc.setQueryData(qk.lights, [makeLight({ id: 'a', name: 'A' }), makeLight({ id: 'b', name: 'B' })]);
  return qc;
}
const names = (qc) => Object.fromEntries(qc.getQueryData(qk.lights).map((l) => [l.id, l.name]));

describe('useUpdateLight', () => {
  it('renames optimistically and keeps the server answer', async () => {
    const qc = seeded();
    const req = deferred();
    api.updateLight.mockReturnValue(req.promise);
    const { result } = renderHook(() => useUpdateLight(), { wrapper: queryWrapper(qc) });

    act(() => result.current.mutate({ id: 'a', name: 'Lamp' }));
    await waitFor(() => expect(names(qc)).toEqual({ a: 'Lamp', b: 'B' }));
    expect(api.updateLight.mock.calls[0].slice(0, 2)).toEqual(['a', { name: 'Lamp' }]);

    await act(async () => req.resolve(makeLight({ id: 'a', name: 'Lamp', room: 'Kitchen' })));
    expect(qc.getQueryData(qk.lights)[0].room).toBe('Kitchen');
  });

  it('rolls back only the failed light', async () => {
    const qc = seeded();
    const req = deferred();
    api.updateLight.mockImplementation((id) => (id === 'a' ? req.promise : Promise.resolve(makeLight({ id: 'b', name: 'B2' }))));
    const { result } = renderHook(() => ({ a: useUpdateLight(), b: useUpdateLight() }), { wrapper: queryWrapper(qc) });

    act(() => result.current.a.mutate({ id: 'a', name: 'A2' }));
    await act(async () => result.current.b.mutateAsync({ id: 'b', name: 'B2' }));
    await act(async () => req.reject(unreachableError()));

    await waitFor(() => expect(names(qc)).toEqual({ a: 'A', b: 'B2' }));
  });
});

describe('usePressLight', () => {
  beforeEach(() => {
    resetPresses();
    connection.reportSocket('connected');
  });
  afterEach(() => vi.useRealTimers());

  const press = (qc = seeded()) => {
    const { result } = renderHook(() => usePressLight(), { wrapper: queryWrapper(qc) });
    let outcome;
    act(() => {
      result.current.mutateAsync('a').then(
        (value) => (outcome = { value }),
        (error) => (outcome = { error }),
      );
    });
    return { result, qc, outcome: () => outcome };
  };

  it("stays pending while queued and resolves with the board's answer from .light.pressed", async () => {
    api.pressLight.mockResolvedValue(makePress({ light_id: 'a' }));
    const { result, qc, outcome } = press();
    await waitFor(() => expect(api.pressLight).toHaveBeenCalled());
    expect(api.pressLight.mock.calls[0][0]).toBe('a');
    expect(result.current.isPending).toBe(true);

    act(() => settlePress(makePress({ id: 'other', status: 'done', on: false }))); // someone else's press
    act(() => settlePress(makePress({ light_id: 'a', status: 'done', on: true })));
    await waitFor(() => expect(outcome()?.value).toMatchObject({ status: 'done', on: true }));
    expect(qc.getQueryData(qk.lights).some((l) => 'on' in l)).toBe(false);
  });

  it('takes a result that arrived before the POST answered', async () => {
    const req = deferred();
    api.pressLight.mockReturnValue(req.promise);
    const { outcome } = press();
    act(() => settlePress(makePress({ status: 'done', on: false })));
    await act(async () => req.resolve(makePress()));
    await waitFor(() => expect(outcome()?.value).toMatchObject({ on: false }));
    expect(api.lightPress).not.toHaveBeenCalled();
  });

  it('rejects a failed press with its error code', async () => {
    api.pressLight.mockResolvedValue(makePress());
    const { outcome } = press();
    await waitFor(() => expect(api.pressLight).toHaveBeenCalled());
    act(() =>
      settlePress(makePress({ status: 'failed', error: { code: 'press_expired', message: 'The board was busy.' } })),
    );
    await waitFor(() => expect(outcome()?.error).toBeInstanceOf(ApiError));
    expect(outcome().error).toMatchObject({ code: 'press_expired', message: 'The board was busy.' });
  });

  it('polls the press while the socket is down', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    connection.reportSocket('disconnected');
    api.pressLight.mockResolvedValue(makePress());
    api.lightPress
      .mockResolvedValueOnce(makePress({ status: 'running', attempts: 1 }))
      .mockResolvedValueOnce(makePress({ status: 'done', on: true }));
    const { outcome } = press();
    await waitFor(() => expect(api.pressLight).toHaveBeenCalled());

    await act(() => vi.advanceTimersByTimeAsync(PRESS_POLL_MS.socketDown * 2));
    expect(api.lightPress.mock.calls[0].slice(0, 2)).toEqual(['a', 'p-1']);
    await waitFor(() => expect(outcome()?.value).toMatchObject({ on: true }));
  });

  it("says the switch didn't respond when the press is gone or never ends", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.pressLight.mockResolvedValue(makePress());
    api.lightPress.mockResolvedValue(makePress({ status: 'running' }));
    const { outcome } = press();
    await waitFor(() => expect(api.pressLight).toHaveBeenCalled());
    await act(() => vi.advanceTimersByTimeAsync(PRESS_TIMEOUT_MS + PRESS_POLL_MS.socketUp));
    await waitFor(() => expect(outcome()?.error?.code).toBe('device_unreachable'));

    resetPresses();
    api.lightPress.mockRejectedValue(new ApiError({ message: 'Press not found.', status: 404 }));
    const second = press();
    await act(() => vi.advanceTimersByTimeAsync(PRESS_POLL_MS.socketUp));
    await waitFor(() => expect(second.outcome()?.error?.code).toBe('device_unreachable'));
  });
});

describe('useBoardLights', () => {
  const board = makeBoard();

  it("doesn't ask for lights without a switch board", () => {
    const { result } = renderHook(() => useBoardLights([makeDevice()]), { wrapper: queryWrapper(createTestQueryClient()) });
    expect(result.current.boards).toEqual([]);
    expect(result.current.lights).toEqual([]);
    expect(api.lights).not.toHaveBeenCalled();
  });

  it('joins the lights with their board', async () => {
    api.lights.mockResolvedValue([makeLight({ id: 'a', device_id: board.id })]);
    const { result } = renderHook(() => useBoardLights([makeDevice(), board]), { wrapper: queryWrapper(createTestQueryClient()) });
    expect(result.current.boards).toEqual([board]);
    await waitFor(() => expect(result.current.lights).toHaveLength(1));
    expect(result.current.lights[0]).toMatchObject({ id: 'a', online: true, board });
  });
});

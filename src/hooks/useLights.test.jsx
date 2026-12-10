import { describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { api } from '../api/endpoints';
import { createTestQueryClient, deferred, queryWrapper } from '../test/utils';
import { makeBoard, makeDevice, makeLight, unreachableError } from '../test/fixtures';
import { qk } from './keys';
import { useAllLightsOff, useBoardLights, useUpdateLight } from './useLights';

vi.mock('../api/endpoints');

function seeded() {
  const qc = createTestQueryClient();
  qc.setQueryData(qk.lights, [makeLight({ id: 'a', on: false }), makeLight({ id: 'b', on: true })]);
  return qc;
}
const lights = (qc) => Object.fromEntries(qc.getQueryData(qk.lights).map((l) => [l.id, l.on]));

describe('useUpdateLight', () => {
  it('switches optimistically and keeps the server answer', async () => {
    const qc = seeded();
    const req = deferred();
    api.updateLight.mockReturnValue(req.promise);
    const { result } = renderHook(() => useUpdateLight(), { wrapper: queryWrapper(qc) });

    act(() => result.current.mutate({ id: 'a', on: true }));
    await waitFor(() => expect(lights(qc)).toEqual({ a: true, b: true }));
    expect(api.updateLight.mock.calls[0].slice(0, 2)).toEqual(['a', { on: true }]);

    await act(async () => req.resolve(makeLight({ id: 'a', on: true, name: 'Lamp' })));
    expect(qc.getQueryData(qk.lights)[0].name).toBe('Lamp');
  });

  it('rolls back only the failed light', async () => {
    const qc = seeded();
    const req = deferred();
    api.updateLight.mockImplementation((id) => (id === 'a' ? req.promise : Promise.resolve(makeLight({ id: 'b', on: false }))));
    const { result } = renderHook(() => ({ a: useUpdateLight(), b: useUpdateLight() }), { wrapper: queryWrapper(qc) });

    act(() => result.current.a.mutate({ id: 'a', on: true }));
    await act(async () => result.current.b.mutateAsync({ id: 'b', on: false }));
    await act(async () => req.reject(unreachableError()));

    await waitFor(() => expect(lights(qc)).toEqual({ a: false, b: false }));
  });
});

describe('useAllLightsOff', () => {
  it('turns the given lights off at once and restores them on error', async () => {
    const qc = seeded();
    const req = deferred();
    api.allLightsOff.mockReturnValue(req.promise);
    const { result } = renderHook(() => useAllLightsOff(), { wrapper: queryWrapper(qc) });

    act(() => result.current.mutate(['b']));
    await waitFor(() => expect(lights(qc)).toEqual({ a: false, b: false }));
    await act(async () => req.reject(unreachableError()));
    await waitFor(() => expect(lights(qc)).toEqual({ a: false, b: true }));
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

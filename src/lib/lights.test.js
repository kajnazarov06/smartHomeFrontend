import { describe, expect, it } from 'vitest';
import { countOn, groupByRoom, isSwitchBoard, roomOptions, withBoards } from './lights';
import { makeBoard, makeDevice, makeLight } from '../test/fixtures';

describe('lights helpers', () => {
  it('tells switch boards from other devices', () => {
    expect(isSwitchBoard(makeBoard())).toBe(true);
    expect(isSwitchBoard(makeDevice())).toBe(false);
    expect(isSwitchBoard(undefined)).toBe(false);
  });

  it('takes a light’s online state from its board', () => {
    const lights = withBoards(
      [makeLight(), makeLight({ id: 'x', device_id: 'SW-2' }), makeLight({ id: 'y', device_id: 'gone' })],
      [makeBoard(), makeBoard({ id: 'SW-2', online: false })],
    );
    expect(lights.map((l) => l.online)).toEqual([true, false, false]);
    expect(lights[0].board.name).toBe('Living room board');
  });

  it('counts only reachable lights that are on', () => {
    expect(countOn([{ on: true, online: true }, { on: true, online: false }, { on: false, online: true }])).toBe(1);
  });

  it('groups by room in first-seen order, with no-room lights last', () => {
    const groups = groupByRoom([
      makeLight({ id: 'a', room: null }),
      makeLight({ id: 'b', room: 'Kitchen' }),
      makeLight({ id: 'c', room: 'Hallway' }),
      makeLight({ id: 'd', room: 'Kitchen' }),
    ]);
    expect(groups.map((g) => [g.room, g.lights.map((l) => l.id)])).toEqual([
      ['Kitchen', ['b', 'd']],
      ['Hallway', ['c']],
      ['Other', ['a']],
    ]);
  });

  it('offers the default rooms plus rooms already in use', () => {
    expect(roomOptions([makeLight({ room: 'Garage' }), makeLight({ room: 'Kitchen' })])).toEqual([
      'Living room',
      'Bedroom',
      'Kitchen',
      'Hallway',
      'Bathroom',
      'Garage',
    ]);
  });
});

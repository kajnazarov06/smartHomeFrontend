import { describe, expect, it } from 'vitest';
import { describePress, groupByRoom, isDefaultLightName, isSwitchBoard, lightsOf, roomOptions, withBoards } from './lights';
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

  it("describes the board's answer to a press", () => {
    expect([true, false, null].map(describePress)).toEqual(['Turned on', 'Turned off', 'Pressed']);
  });

  it("lists a board's lights in button order and spots default names", () => {
    const list = [makeLight({ id: 'b', button: 2 }), makeLight({ id: 'x', device_id: 'SW-2' }), makeLight({ id: 'a', button: 1 })];
    expect(lightsOf(list, 'SW-1').map((l) => l.id)).toEqual(['a', 'b']);
    expect(isDefaultLightName(makeLight({ button: 3, name: 'Button 3' }))).toBe(true);
    expect(isDefaultLightName(makeLight({ button: 3, name: 'Lamp' }))).toBe(false);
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

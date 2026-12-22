import { describeError } from '../api/client';
import { CAP } from './deviceTypes';

// Lights are the buttons of switch boards. A board is a device with the `switch` capability; a light carries
// `device_id` + `button`, and its online state is its board's. The board owns on/off: the app only presses a
// button and shows what the board answered, it never knows whether a light is on.

export const ROOMS = ['Living room', 'Bedroom', 'Kitchen', 'Hallway', 'Bathroom'];
export const OTHER_ROOM = 'Other';
export const LIGHT_NAME_SUGGESTIONS = ['Main room light', 'Reading lamp', 'Ceiling light', 'Desk lamp'];

export const isSwitchBoard = (device) => !!device?.capabilities?.includes(CAP.SWITCH);

/** Lights joined with their board: `{...light, online, board}`. Lights of an unknown board count as offline. */
export function withBoards(lights = [], devices = []) {
  const byId = new Map(devices.map((d) => [d.id, d]));
  return lights.map((l) => {
    const board = byId.get(l.device_id) ?? null;
    return { ...l, board, online: !!board?.online };
  });
}

/** Lights of one board, in button order. */
export const lightsOf = (lights = [], deviceId) =>
  lights.filter((l) => l.device_id === deviceId).sort((a, b) => a.button - b.button);

/** "Button 2" is the name the backend gives a button the board didn't name. */
export const isDefaultLightName = (light) => light.name === `Button ${light.button}`;

/** What a press did, from the board's answer `on` (`null` = it didn't say). */
export const describePress = (on) => (on === true ? 'Turned on' : on === false ? 'Turned off' : 'Pressed');

/** `[{room, lights}]` in the order rooms first appear; lights without a room go last under "Other". */
export function groupByRoom(lights) {
  const groups = new Map();
  for (const l of lights) {
    const room = l.room || OTHER_ROOM;
    if (!groups.has(room)) groups.set(room, []);
    groups.get(room).push(l);
  }
  const rooms = [...groups.keys()].filter((r) => r !== OTHER_ROOM);
  if (groups.has(OTHER_ROOM)) rooms.push(OTHER_ROOM);
  return rooms.map((room) => ({ room, lights: groups.get(room) }));
}

/** The default rooms plus any room a light already uses. */
export function roomOptions(lights = []) {
  const used = lights.map((l) => l.room).filter(Boolean);
  return [...new Set([...ROOMS, ...used])];
}

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const lightNameError = (name) => (name.trim() ? null : 'Give this light a name.');

/** Error text for a light or switch board ("Switch didn't respond"). */
export const describeSwitchError = (err) => describeError(err, undefined, 'switch');

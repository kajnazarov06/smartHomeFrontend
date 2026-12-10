import { describeError } from '../api/client';
import { CAP } from './deviceTypes';

// Lights are the channels of switch boards. A board is a device with the `switch` capability; a light
// carries `device_id` + `channel`, and its online state is its board's.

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

/** A light is lit when it is on and its board is reachable. */
export const isLit = (light) => !!(light.on && light.online);

/** Lights that are on and reachable. */
export const countOn = (lights) => lights.filter(isLit).length;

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

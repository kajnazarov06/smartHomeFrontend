// Values the backend sends in `device.type` and `device.capabilities`. Compare against these, never a literal.

export const DEVICE_TYPE = Object.freeze({
  CLOCK: 'clock',
  SWITCH: 'switch',
});

export const CAP = Object.freeze({
  CLOCK: 'clock',
  ALARM: 'alarm',
  TEMPERATURE: 'temperature',
  HUMIDITY: 'humidity',
  SWITCH: 'switch',
});

/**
 * What to call a device in user text: "switch" for a switch board, otherwise "clock". Works on a device
 * (`capabilities`) and on a discovery or probe result (`type` only).
 */
export const deviceNoun = (device) =>
  device?.type === DEVICE_TYPE.SWITCH || device?.capabilities?.includes(CAP.SWITCH) ? 'switch' : 'clock';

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

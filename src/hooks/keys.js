/** Every TanStack Query key in one place, so list/detail/alarms caches can't drift apart. */
export const qk = {
  user: ['user'],
  authStatus: ['auth-status'],
  devices: ['devices'],
  device: (id) => ['device', id],
  alarms: (deviceId) => ['alarms', deviceId],
  /** Without `range` this is the prefix for every range of a device. */
  readings: (deviceId, range) => (range ? ['readings', deviceId, range] : ['readings', deviceId]),
  /** `{data: [driver], meta: {stale}}` of a device. */
  drivers: (deviceId) => ['drivers', deviceId],
  /** Without `driverId` this is the prefix for every driver of a device. */
  driverRuns: (deviceId, driverId) => (driverId ? ['driver-runs', deviceId, driverId] : ['driver-runs', deviceId]),
  discovery: ['discovery'],
  lights: ['lights'],
  invitation: (token) => ['invitation', token],
  invitations: ['invitations'],
  members: ['members'],
};

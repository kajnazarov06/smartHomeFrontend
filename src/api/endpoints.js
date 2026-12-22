import { http, csrfCookie } from './client';

const data = (res) => res.data;
const unwrap = (res) => res.data?.data;
const driverBase = (id, driverId) =>
  `/api/devices/${encodeURIComponent(id)}/drivers${driverId ? `/${encodeURIComponent(driverId)}` : ''}`;

export const api = {
  // Auth
  authStatus: () => http.get('/api/auth/status').then(data),
  me: () => http.get('/api/user', { skipAuthRedirect: true }).then(unwrap),
  login: async (body) => {
    await csrfCookie();
    return http.post('/api/auth/login', body, { skipAuthRedirect: true }).then(unwrap);
  },
  register: async (body) => {
    await csrfCookie();
    return http.post('/api/auth/register', body, { skipAuthRedirect: true }).then(unwrap);
  },
  logout: () => http.post('/api/auth/logout'),
  invitation: (token) => http.get(`/api/auth/invitations/${encodeURIComponent(token)}`).then(unwrap),

  // Home (owner only): invitation links and members
  invitations: () => http.get('/api/invitations').then(unwrap),
  createInvitation: (label) => http.post('/api/invitations', label ? { label } : {}).then(unwrap),
  revokeInvitation: (id) => http.delete(`/api/invitations/${encodeURIComponent(id)}`),
  members: () => http.get('/api/members').then(unwrap),
  setMemberPermissions: (memberId, deviceId, permissions) =>
    http
      .put(`/api/members/${encodeURIComponent(memberId)}/devices/${encodeURIComponent(deviceId)}`, { permissions })
      .then(unwrap),
  removeMember: (id) => http.delete(`/api/members/${encodeURIComponent(id)}`),

  // Devices
  devices: () => http.get('/api/devices').then(unwrap),
  device: (id) => http.get(`/api/devices/${encodeURIComponent(id)}`).then(unwrap),
  renameDevice: (id, name) => http.patch(`/api/devices/${encodeURIComponent(id)}`, { name }).then(unwrap),
  updateSettings: (id, settings) =>
    http.put(`/api/devices/${encodeURIComponent(id)}/settings`, settings).then(unwrap),
  removeDevice: (id, { force = false } = {}) =>
    http.delete(`/api/devices/${encodeURIComponent(id)}`, { params: force ? { force: 1 } : undefined }),
  readings: (id, range) =>
    http.get(`/api/devices/${encodeURIComponent(id)}/readings`, { params: { range } }).then(unwrap),

  // Alarms
  alarms: (id) => http.get(`/api/devices/${encodeURIComponent(id)}/alarms`).then(data),
  createAlarm: (id, alarm) => http.post(`/api/devices/${encodeURIComponent(id)}/alarms`, alarm).then(unwrap),
  updateAlarm: (id, alarmId, patch) =>
    http.put(`/api/devices/${encodeURIComponent(id)}/alarms/${alarmId}`, patch).then(unwrap),
  deleteAlarm: (id, alarmId) => http.delete(`/api/devices/${encodeURIComponent(id)}/alarms/${alarmId}`),

  // Lights: one per switch-board button. No on/off is stored. A press is queued: 202 with the press
  // `{id, status: queued, …}`; its result comes as `.light.pressed` or from `lightPress` (polling fallback).
  lights: () => http.get('/api/lights').then(unwrap),
  updateLight: (id, patch) => http.patch(`/api/lights/${encodeURIComponent(id)}`, patch).then(unwrap),
  pressLight: (id) => http.post(`/api/lights/${encodeURIComponent(id)}/press`, {}).then(unwrap),
  lightPress: (id, pressId) =>
    http.get(`/api/lights/${encodeURIComponent(id)}/presses/${encodeURIComponent(pressId)}`).then(unwrap),

  // Hardware drivers of a device. `drivers` keeps `{data, meta: {stale}}`; tests answer 202 with a queued run.
  drivers: (id) => http.get(driverBase(id)).then(data),
  driver: (id, driverId) => http.get(driverBase(id, driverId)).then(data),
  watchDriver: (id, driverId) => http.post(`${driverBase(id, driverId)}/watch`, {}).then(unwrap),
  updateDriverSettings: (id, driverId, values) => http.put(`${driverBase(id, driverId)}/settings`, values).then(unwrap),
  setDriverRunning: (id, driverId, running) => http.put(`${driverBase(id, driverId)}/state`, { running }).then(unwrap),
  driverRuns: (id, driverId) => http.get(`${driverBase(id, driverId)}/tests`).then(unwrap),
  driverRun: (id, driverId, runId) => http.get(`${driverBase(id, driverId)}/tests/${runId}`).then(unwrap),
  runDriverTest: (id, driverId, test, input = {}) =>
    http.post(`${driverBase(id, driverId)}/tests/${encodeURIComponent(test)}`, input).then(unwrap),
  stopDriverTest: (id, driverId) => http.post(`${driverBase(id, driverId)}/tests/stop`, {}).then(unwrap),

  // Discovery & pairing
  discovery: () => http.get('/api/discovery').then(data),
  scan: () => http.post('/api/discovery/scan', {}),
  probe: (host) => http.post('/api/discovery/probe', { host }).then(unwrap),
  pairStart: (host) => http.post('/api/pairing/start', { host }).then(data),
  pairConfirm: (host, code) => http.post('/api/pairing/confirm', { host, code }).then(unwrap),
};

/**
 * Test data for smart switches until the backend supports them.
 *
 * Installed into the axios client when `MOCK_SWITCHES` is on (see `mockSwitchesEnabled`). It answers the
 * proposed switch API (`/api/lights*`, switch boards under `/api/devices/{id}`, discovery and pairing of
 * switch hosts) and appends the fake boards to the real `/api/devices` and `/api/discovery` answers.
 * Everything else goes to the backend untouched. State is kept in localStorage, so changes survive a reload.
 *
 * Pairing code `000000` is "wrong", any other 6 digits pair. The "Kitchen board" is offline: toggling its
 * lights answers 503 `device_unreachable`, like the backend does for an unreachable device.
 *
 * Delete this file (and its install line in client.js) once the backend implements the contract in CLAUDE.md.
 */
import axios, { AxiosError } from 'axios';
import { CAP, DEVICE_TYPE } from '../lib/deviceTypes';
import { ERR } from './client';

const STORE_KEY = 'smarthome.mock-switches.v1';
const LATENCY = 250;
const minutesAgo = (m) => new Date(Date.now() - m * 60_000).toISOString();

function seed() {
  return {
    boards: [
      { id: 'SW-7B10', name: 'Living room board', channels: 2, last_ip: '192.168.1.71', rssi: -52, online: true },
      { id: 'SW-22C4', name: 'Hallway switch', channels: 1, last_ip: '192.168.1.74', rssi: -84, online: true },
      { id: 'SW-4E01', name: 'Kitchen board', channels: 2, last_ip: '192.168.1.76', rssi: -60, online: false, last_seen_at: minutesAgo(12) },
    ],
    lights: [
      { id: 'SW-7B10-1', device_id: 'SW-7B10', channel: 1, name: 'Main room light', room: 'Living room', on: true },
      { id: 'SW-7B10-2', device_id: 'SW-7B10', channel: 2, name: 'Reading lamp', room: 'Living room', on: false },
      { id: 'SW-22C4-1', device_id: 'SW-22C4', channel: 1, name: 'Hallway light', room: 'Hallway', on: true },
      { id: 'SW-4E01-1', device_id: 'SW-4E01', channel: 1, name: 'Kitchen ceiling', room: 'Kitchen', on: false },
      { id: 'SW-4E01-2', device_id: 'SW-4E01', channel: 2, name: 'Counter lights', room: 'Kitchen', on: false },
    ],
    // On the network, not paired yet.
    found: [
      { id: 'SW-9A31', host: '192.168.1.78', channels: 2 },
      { id: 'SW-1D07', host: '192.168.1.80', channels: 1 },
    ],
  };
}

let db = null;
function load() {
  if (db) return db;
  try {
    db = JSON.parse(localStorage.getItem(STORE_KEY)) || seed();
  } catch {
    db = seed();
  }
  return db;
}
function save() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(db));
  } catch {
    /* private mode: keep it in memory */
  }
}

/** Back to the seed data (handy in the console: `__resetMockSwitches()`). */
export function resetMockSwitches() {
  db = seed();
  save();
}

/* ---------------- Resources (the shapes the backend should return) ---------------- */

function toDevice(b) {
  return {
    id: b.id,
    name: b.name,
    type: DEVICE_TYPE.SWITCH,
    type_label: 'Smart switch',
    capabilities: [CAP.SWITCH],
    channels: b.channels,
    online: b.online,
    last_seen_at: b.online ? new Date().toISOString() : b.last_seen_at,
    last_ip: b.last_ip,
    fw_version: '1.0.3',
    state: { wifi_rssi: b.online ? b.rssi : null },
    settings: {},
    settings_sync_status: 'synced',
    next_alarm: null,
  };
}

const toFound = (f) => ({
  id: f.id,
  host: f.host,
  name: 'Smart switch',
  type: DEVICE_TYPE.SWITCH,
  supported: true,
  channels: f.channels,
});

/* ---------------- Routing ---------------- */

const ok = (data, status = 200) => ({ status, data });
const fail = (status, message, code, extra = {}) => ({ status, data: { message, code, ...extra } });
const board = (id) => load().boards.find((b) => b.id === id);
const boardLights = (id) => load().lights.filter((l) => l.device_id === id);

function handle(method, path, body) {
  const s = load();
  let m;

  if (method === 'get' && path === '/api/lights') return ok({ data: s.lights });

  if (method === 'post' && path === '/api/lights/off') {
    s.lights = s.lights.map((l) => (board(l.device_id)?.online ? { ...l, on: false } : l));
    return ok({ data: s.lights });
  }

  if ((m = path.match(/^\/api\/lights\/([^/]+)(\/identify)?$/))) {
    const light = s.lights.find((l) => l.id === decodeURIComponent(m[1]));
    if (!light) return fail(404, 'Not found', ERR.DEVICE_NOT_FOUND);
    const online = board(light.device_id)?.online;
    if (m[2] && method === 'post') {
      return online ? ok(null, 202) : fail(503, "Switch didn't respond", ERR.DEVICE_UNREACHABLE);
    }
    if (method === 'patch') {
      if ('name' in body && !String(body.name ?? '').trim()) {
        return fail(422, 'The name field is required.', undefined, { errors: { name: ['The name field is required.'] } });
      }
      if ('on' in body && !online) return fail(503, "Switch didn't respond", ERR.DEVICE_UNREACHABLE);
      const next = { ...light };
      if ('on' in body) next.on = !!body.on;
      if ('name' in body) next.name = String(body.name).trim();
      if ('room' in body) next.room = body.room || null;
      s.lights = s.lights.map((l) => (l.id === light.id ? next : l));
      return ok({ data: next });
    }
  }

  if ((m = path.match(/^\/api\/devices\/([^/]+)(\/settings)?$/))) {
    const b = board(decodeURIComponent(m[1]));
    if (!b) return null; // a clock: let the backend answer
    if (method === 'get') return ok({ data: toDevice(b) });
    if (method === 'patch' || method === 'put') {
      if (body.name != null) b.name = String(body.name).trim() || b.name;
      return ok({ data: toDevice(b) }, b.online ? 200 : 202);
    }
    if (method === 'delete') {
      if (!b.online && !body.force) return fail(503, "Switch didn't respond", ERR.DEVICE_UNREACHABLE);
      s.boards = s.boards.filter((x) => x.id !== b.id);
      s.lights = s.lights.filter((l) => l.device_id !== b.id);
      return ok(null, 204);
    }
  }

  const host = body?.host;
  const found = s.found.find((f) => f.host === host || f.id === host);
  if (found && method === 'post' && path === '/api/discovery/probe') return ok({ data: { ...toFound(found), paired_here: false } });
  if (found && method === 'post' && path === '/api/pairing/start') {
    // eslint-disable-next-line no-console
    console.info(`[mock switches] ${found.id} pairing code: 482913 (any code but 000000 works)`);
    return ok({ expires_in: 120 });
  }
  if (found && method === 'post' && path === '/api/pairing/confirm') {
    if (body.code === '000000') {
      return fail(422, 'Wrong pairing code', ERR.INVALID_PAIRING_CODE, { attempts_left: 4 });
    }
    const b = { id: found.id, name: 'Smart switch', channels: found.channels, last_ip: found.host, rssi: -58, online: true };
    s.boards.push(b);
    s.found = s.found.filter((f) => f.id !== found.id);
    for (let ch = 1; ch <= found.channels; ch++) {
      s.lights.push({ id: `${b.id}-${ch}`, device_id: b.id, channel: ch, name: `Switch ${ch}`, room: null, on: false });
    }
    return ok({ data: toDevice(b) }, 201);
  }

  return null;
}

/** Merge the fake boards into the backend's own answers. */
function augment(method, path, data) {
  const s = load();
  if (method === 'get' && path === '/api/devices' && Array.isArray(data?.data)) {
    return { ...data, data: [...data.data, ...s.boards.map(toDevice)] };
  }
  if (method === 'get' && path === '/api/discovery' && data) {
    return { ...data, data: [...(data.data ?? []), ...s.found.map(toFound)] };
  }
  return data;
}

function parseBody(config) {
  try {
    return typeof config.data === 'string' ? JSON.parse(config.data) : (config.data ?? {});
  } catch {
    return {};
  }
}

function respond(config, { status, data }) {
  const response = { data, status, statusText: String(status), headers: {}, config, request: {} };
  return new Promise((resolve, reject) =>
    setTimeout(() => {
      if (status < 400) resolve(response);
      else reject(new AxiosError(data?.message, AxiosError.ERR_BAD_RESPONSE, config, {}, response));
    }, LATENCY),
  );
}

export function installMockSwitches(http) {
  const real = axios.getAdapter(axios.defaults.adapter);
  http.interceptors.request.use((config) => {
    const method = (config.method || 'get').toLowerCase();
    const path = new URL(config.url, 'http://x').pathname;
    const body = { ...parseBody(config), ...(config.params?.force ? { force: true } : {}) };
    const answer = handle(method, path, body);
    if (answer) {
      save();
      config.adapter = () => respond(config, answer);
    } else if (method === 'get' && (path === '/api/devices' || path === '/api/discovery')) {
      config.adapter = async (cfg) => {
        const res = await real(cfg);
        // An adapter hands back the raw body; axios parses JSON only after it.
        let data = res.data;
        try {
          if (typeof data === 'string') data = JSON.parse(data);
        } catch {
          return res;
        }
        return { ...res, data: augment(method, path, data) };
      };
    }
    return config;
  });
  if (typeof window !== 'undefined') window.__resetMockSwitches = resetMockSwitches;
}

/** On when `MOCK_SWITCHES` (runtime env.js) or `VITE_MOCK_SWITCHES` (Vite) is "true". */
export function mockSwitchesEnabled() {
  const flag = (typeof window !== 'undefined' && window.__ENV__?.MOCK_SWITCHES) || import.meta.env?.VITE_MOCK_SWITCHES;
  return String(flag) === 'true';
}

import { beforeEach, describe, expect, it, vi } from 'vitest';
import axios from 'axios';
import { installMockSwitches, resetMockSwitches } from './mockSwitches';

function client() {
  const http = axios.create({ baseURL: '/' });
  installMockSwitches(http);
  return http;
}

describe('mock switches', () => {
  beforeEach(() => {
    localStorage.clear();
    resetMockSwitches();
  });

  it('serves the seeded lights and switches one', async () => {
    const http = client();
    const { data } = await http.get('/api/lights');
    expect(data.data).toHaveLength(5);
    const res = await http.patch('/api/lights/SW-7B10-2', { on: true });
    expect(res.data.data).toMatchObject({ name: 'Reading lamp', on: true });
    expect(JSON.parse(localStorage.getItem('smarthome.mock-switches.v1')).lights[1].on).toBe(true);
  });

  it('answers 503 device_unreachable for a light on the offline board', async () => {
    const err = await client().patch('/api/lights/SW-4E01-1', { on: true }).catch((e) => e);
    expect(err.response.status).toBe(503);
    expect(err.response.data.code).toBe('device_unreachable');
  });

  it('pairs a found switch and creates a light per channel', async () => {
    const http = client();
    const bad = await http.post('/api/pairing/confirm', { host: '192.168.1.78', code: '000000' }).catch((e) => e);
    expect(bad.response.data).toMatchObject({ code: 'invalid_pairing_code', attempts_left: 4 });

    const { data } = await http.post('/api/pairing/confirm', { host: '192.168.1.78', code: '123456' });
    expect(data.data).toMatchObject({ id: 'SW-9A31', type: 'switch', capabilities: ['switch'], channels: 2 });
    const lights = (await http.get('/api/lights')).data.data.filter((l) => l.device_id === 'SW-9A31');
    expect(lights.map((l) => l.name)).toEqual(['Switch 1', 'Switch 2']);
  });

  it('removes a board with its lights', async () => {
    const http = client();
    await http.delete('/api/devices/SW-7B10');
    const { data } = await http.get('/api/lights');
    expect(data.data.some((l) => l.device_id === 'SW-7B10')).toBe(false);
  });

  it('appends the boards to the backend device list (raw JSON body from the adapter)', async () => {
    const spy = vi.spyOn(axios, 'getAdapter').mockReturnValue(async (config) => ({
      data: JSON.stringify({ data: [{ id: 'clk-1', type: 'clock' }] }),
      status: 200,
      statusText: 'OK',
      headers: { 'content-type': 'application/json' },
      config,
    }));
    const { data } = await client().get('/api/devices');
    spy.mockRestore();
    expect(data.data.map((d) => d.id)).toEqual(['clk-1', 'SW-7B10', 'SW-22C4', 'SW-4E01']);
  });
});

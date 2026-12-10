import { describe, expect, it } from 'vitest';
import { deviceNoun } from './deviceTypes';

describe('deviceNoun', () => {
  it('calls a switch board a switch, by capability or by discovery type', () => {
    expect(deviceNoun({ type: 'switch', capabilities: ['switch'] })).toBe('switch');
    expect(deviceNoun({ capabilities: ['switch'] })).toBe('switch');
    expect(deviceNoun({ type: 'switch' })).toBe('switch');
  });

  it('calls anything else a clock', () => {
    expect(deviceNoun({ type: 'clock', capabilities: ['clock', 'alarm'] })).toBe('clock');
    expect(deviceNoun(null)).toBe('clock');
  });
});
